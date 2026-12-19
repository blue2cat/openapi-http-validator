import type { ValidateFunction } from 'ajv/dist/2020.js';

import type { Documents } from './documents.ts';
import { ValidationError, type ValidationIssue } from './errors.ts';
import { appendPointer } from './json-pointer.ts';
import type { OperationDeclarations } from './operations.ts';
import type { HttpRequest, Operation, RequestResult, ValidatorOptions } from './types.ts';
import {
  createCompiler,
  collectSchemaIssues,
  normalizeHeaders,
  parseContentType,
  isJson,
} from './validation.ts';

type ValidateRequest = (
  request: HttpRequest,
  path: Readonly<Record<string, string>>,
  basePath: string,
  readBody: (() => Promise<unknown>) | undefined,
) => Promise<RequestResult>;

export function compileRequests(
  documents: Documents,
  options: ValidatorOptions,
): (declarations: OperationDeclarations) => ValidateRequest {
  const settings = typeof options.requests === 'object' ? options.requests : {};
  const policy = {
    useDefaults: true,
    allErrors: settings.allErrors ?? false,
    validateFormats: options.validateFormats !== false,
    mode: options.validateFormats === 'full' ? ('full' as const) : ('fast' as const),
  };
  const compileParameter = createCompiler(documents, { ...policy, coerceTypes: true });
  const compileQuery = createCompiler(documents, { ...policy, coerceTypes: 'array' });
  const compileBody = createCompiler(documents, {
    ...policy,
    coerceTypes: settings.coerceBody ?? false,
    removeAdditional: settings.removeAdditional ?? false,
  });

  return function prepare({ operation, parameters: declarations, requestBody }) {
    const queryChecks = new Map<string, QueryCheck>();
    const pathChecks = new Map<string, ValidateFunction>();
    for (const { definition, schema } of declarations) {
      const { name, style } = definition;
      if (typeof name !== 'string' || !schema) {
        throw new TypeError('Expected a named parameter with a schema');
      }
      if (definition.in === 'query') {
        if (style !== undefined && style !== 'form') {
          throw new TypeError('Only form query parameters are supported');
        }
        const compile = definition.explode === false ? compileParameter : compileQuery;
        const validate = compile(schema);
        queryChecks.set(name, { validate, required: definition.required === true });
        continue;
      }
      if (definition.in !== 'path') {
        throw new TypeError('Only path and query parameters are supported');
      }
      if (style !== undefined && style !== 'simple') {
        throw new TypeError('Only simple path parameters are supported');
      }
      const validate = compileParameter(schema);
      pathChecks.set(name, validate);
    }

    const media = new Map<string, ValidateFunction | undefined>();
    for (const [name, declaration] of requestBody?.content ?? []) {
      const type = name.toLowerCase();
      if (!isJson(type)) {
        throw new TypeError('Only JSON request media types are supported');
      }
      if (media.has(type)) {
        throw new TypeError(`Duplicate request media type ${name}`);
      }
      const validate = declaration.schema && compileBody(declaration.schema);
      media.set(type, validate);
    }

    const allowUnknown =
      operation.definition['x-eov-allow-unknown-query-parameters'] ??
      settings.allowUnknownQueryParameters;
    return compileRequest({
      operation,
      pathChecks,
      queryChecks,
      media,
      required: requestBody?.required === true,
      allowUnknown: allowUnknown === true,
      allErrors: policy.allErrors,
    });
  };
}

interface QueryCheck {
  validate: ValidateFunction;
  required: boolean;
}

interface RequestChecks {
  queryChecks: ReadonlyMap<string, QueryCheck>;
  operation: Operation;
  pathChecks: ReadonlyMap<string, ValidateFunction>;
  media: ReadonlyMap<string, ValidateFunction | undefined>;
  required: boolean;
  allowUnknown: boolean;
  allErrors: boolean;
}

function compileRequest({
  operation,
  pathChecks,
  queryChecks,
  media,
  required,
  allowUnknown,
  allErrors,
}: RequestChecks): ValidateRequest {
  function invalid(status: number, issues: ValidationIssue[]): RequestResult {
    return { kind: 'invalid', operation, error: new ValidationError(status, issues) };
  }

  function validatePath(decoded: Readonly<Record<string, string>>, issues: ValidationIssue[]) {
    const path: Record<string, unknown> = { ...decoded };
    for (const [name, validate] of pathChecks) {
      const parameter = { value: Object.hasOwn(path, name) ? path[name] : undefined };
      if (validate(parameter)) {
        path[name] = parameter.value;
        continue;
      }

      const pointer = appendPointer('', name);
      collectSchemaIssues(issues, validate, 'path', pointer);
      if (!allErrors) {
        break;
      }
    }

    return path;
  }

  function collectUnknownParameters(query: URLSearchParams, issues: ValidationIssue[]): void {
    const keys = query.keys();
    const names = allErrors ? new Set(keys) : keys;
    for (const name of names) {
      if (queryChecks.has(name)) {
        continue;
      }
      issues.push({
        in: 'query',
        path: appendPointer('', name),
        code: 'unknown_parameter',
        message: 'Undeclared query parameter',
      });
      if (!allErrors) {
        break;
      }
    }
  }

  function validateQuery(
    raw: string | undefined,
    issues: ValidationIssue[],
  ): Record<string, unknown> {
    const query = new URLSearchParams(raw);
    if (!allowUnknown) {
      collectUnknownParameters(query, issues);
      if (issues.length && !allErrors) {
        return {};
      }
    }

    const parameters = Object.fromEntries<unknown>(query);
    for (const [name, check] of queryChecks) {
      const pointer = appendPointer('', name);
      const values = query.getAll(name);
      if (values.length === 0 && !check.required) {
        continue;
      }
      const parameter = { value: values.length > 1 ? values : values[0] };
      if (check.validate(parameter)) {
        parameters[name] = parameter.value;
        continue;
      }
      collectSchemaIssues(issues, check.validate, 'query', pointer);
      if (!allErrors) {
        return {};
      }
    }

    return parameters;
  }

  return async function validateRequest(request, decoded, basePath, readBody) {
    const headers = normalizeHeaders(request);
    const type = parseContentType(headers['content-type']);
    if ((readBody || request.body !== undefined) && !media.has(type)) {
      return invalid(415, [
        {
          in: 'header',
          path: '/content-type',
          code: 'unsupported_media_type',
          message: 'Expected a declared JSON media type',
        },
      ]);
    }

    let input = request.body;
    if (readBody) {
      try {
        input = await readBody();
      } catch (error) {
        if (error instanceof ValidationError) {
          return { kind: 'invalid', operation, error };
        }
        if (error instanceof SyntaxError) {
          return invalid(400, [
            { in: 'body', path: '', code: 'malformed_json', message: 'Invalid JSON' },
          ]);
        }
        throw error;
      }
    }
    const issues: ValidationIssue[] = [];
    const path = validatePath(decoded, issues);
    if (issues.length && !allErrors) {
      return invalid(400, issues);
    }

    const query = validateQuery(request.query, issues);
    if (issues.length && !allErrors) {
      return invalid(400, issues);
    }

    const body = { value: structuredClone(input) };
    const validate = media.get(type);
    if (body.value === undefined && required) {
      issues.push({ in: 'body', path: '', code: 'required', message: 'Missing request body' });
    }
    if (body.value !== undefined && validate && !validate(body)) {
      collectSchemaIssues(issues, validate, 'body', '');
    }
    if (issues.length) {
      return invalid(400, issues);
    }

    const values = {
      path,
      query,
      headers,
      cookies: { ...request.cookies },
      body: body.value,
    };
    return { kind: 'valid', operation, basePath, values };
  };
}
