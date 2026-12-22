import type { ValidateFunction } from 'ajv/dist/2020.js';

import type { Documents } from './documents.ts';
import { ValidationError, type ValidationIssue } from './errors.ts';
import type { OperationDeclarations } from './operations.ts';
import type { HttpResponse, ResponseResult, ValidatorOptions } from './types.ts';
import {
  createCompiler,
  collectSchemaIssues,
  isJson,
  normalizeHeaders,
  parseContentType,
} from './validation.ts';

type ValidateResponse = (response: HttpResponse) => ResponseResult;

export function compileResponses(
  documents: Documents,
  options: ValidatorOptions,
): (declarations: OperationDeclarations) => ValidateResponse {
  const settings = typeof options.responses === 'object' ? options.responses : {};
  const compile = createCompiler(documents, {
    coerceTypes: settings.coerceBody ?? false,
    removeAdditional: settings.removeAdditional ?? false,
    allErrors: settings.allErrors ?? false,
    forbidden: 'writeOnly' as const,
    formats: options.formats,
    validateFormats: options.validateFormats !== false,
    mode: options.validateFormats === 'full' ? 'full' : 'fast',
  });
  return function prepare({ responses }) {
    const checks = new Map<string, { type: string; validate: ValidateFunction | undefined }>();
    for (const [status, response] of responses) {
      if (response.headers.size || response.content.size > 1) {
        throw new TypeError('Expected one JSON response type and no declared headers');
      }
      if (!response.content.size) {
        checks.set(status, { type: '', validate: undefined });
      }
      for (const [name, media] of response.content) {
        const type = name.toLowerCase();
        if (!isJson(type)) {
          throw new TypeError('Only JSON response types are supported');
        }
        const validate = media.schema && compile(media.schema);
        checks.set(status, { type, validate });
      }
    }
    return function validateResponse(response) {
      const status = String(response.status);
      const check = checks.get(status) ?? checks.get(status[0] + 'XX') ?? checks.get('default');
      const headers = normalizeHeaders(response);
      const type = parseContentType(headers['content-type']);
      if (!check || (type && type !== check.type) || (!check.type && response.body !== undefined)) {
        return invalid([
          { in: 'response', path: '', code: 'no_response_schema', message: 'Undeclared response' },
        ]);
      }
      const body = { value: structuredClone(response.body) };
      if (check.validate && !check.validate(body)) {
        const issues: ValidationIssue[] = [];
        collectSchemaIssues(issues, check.validate, 'response', '');
        return invalid(issues);
      }
      if (!type && check.type && body.value !== undefined) {
        return {
          kind: 'valid',
          headers: { ...headers, 'content-type': check.type },
          body: body.value,
        };
      }
      return { kind: 'valid', headers, body: body.value };
    };
  };
}

function invalid(issues: ValidationIssue[]): ResponseResult {
  return { kind: 'invalid', error: new ValidationError(500, issues) };
}
