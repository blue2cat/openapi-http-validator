import type { ValidateFunction } from 'ajv/dist/2020.js';

import {
  childSchemas,
  DocumentError,
  type Documents,
  formatLocation,
  isRecord,
  type Located,
  type SchemaEntry,
} from './documents.ts';
import { ValidationError, type ValidationIssue } from './errors.ts';
import { appendPointer } from './json-pointer.ts';
import type { OperationDeclarations } from './operations.ts';
import { compileContext, compileValue } from './schema-context.ts';
import type { HttpRequest, Operation, RequestResult, ValidatorOptions } from './types.ts';

type ValidateRequest = (
  request: HttpRequest,
  path: Readonly<Record<string, string>>,
  basePath: string,
) => RequestResult;

export function compileRequests(
  documents: Documents,
  options: ValidatorOptions,
): (declarations: OperationDeclarations) => ValidateRequest {
  for (const entry of documents.schemaEntries) {
    checkSchema(entry);
  }
  const settings = typeof options.requests === 'object' ? options.requests : {};
  const policy = {
    useDefaults: true,
    allErrors: settings.allErrors ?? false,
    validateFormats: options.validateFormats !== false,
    mode: options.validateFormats === 'full' ? ('full' as const) : ('fast' as const),
  };
  const compileParameter = createCompiler(documents, { ...policy, coerceTypes: true });
  const compileBody = createCompiler(documents, {
    ...policy,
    coerceTypes: settings.coerceBody ?? false,
    removeAdditional: settings.removeAdditional ?? false,
  });

  return function prepare({ operation, parameters: declarations, requestBody }) {
    const checks = new Map<string, ValidateFunction>();
    for (const { definition, schema } of declarations) {
      if (definition.in !== 'path' || typeof definition.name !== 'string' || !schema) {
        throw new TypeError('Only schema-based path parameters are supported');
      }
      if (definition.style !== undefined && definition.style !== 'simple') {
        throw new TypeError('Only simple path parameters are supported');
      }
      const validate = compileParameter(schema);
      checks.set(definition.name, validate);
    }

    const media = new Map<string, ValidateFunction | undefined>();
    for (const [name, declaration] of requestBody?.content ?? []) {
      const type = name.toLowerCase();
      if (type !== 'application/json' && !type.endsWith('+json')) {
        throw new TypeError('Only JSON request media types are supported');
      }
      const validate = declaration.schema && compileBody(declaration.schema);
      media.set(type, validate);
    }

    const allowUnknown =
      operation.definition['x-eov-allow-unknown-query-parameters'] ??
      settings.allowUnknownQueryParameters;
    return compileRequest({
      operation,
      checks,
      media,
      required: requestBody?.required === true,
      allowUnknown: allowUnknown === true,
    });
  };
}

// Unsupported dynamic references can fall back to the wrapper validator.
function checkSchema(at: Located): void {
  if (!isRecord(at.value)) {
    return;
  }
  if (Object.hasOwn(at.value, '$dynamicRef') || Object.hasOwn(at.value, '$async')) {
    throw new DocumentError(
      'schema_compilation_failed',
      formatLocation(at),
      'Dynamic references and asynchronous schemas are unsupported',
    );
  }
  for (const child of childSchemas(at)) {
    checkSchema(child);
  }
}

function createCompiler(documents: Documents, policy: Parameters<typeof compileContext>[1]) {
  let context: ReturnType<typeof compileContext> | undefined;
  const validators = new Map<string, ValidateFunction>();

  return function compileSchema(schema: SchemaEntry): ValidateFunction {
    const reference = formatLocation(schema);
    const existing = validators.get(reference);
    if (existing) {
      return existing;
    }
    try {
      context ??= compileContext(documents, policy);
      const validate = compileValue(context, reference);
      validators.set(reference, validate);
      return validate;
    } catch (cause) {
      throw new DocumentError(
        'schema_compilation_failed',
        reference,
        'Cannot compile request schema',
        { cause },
      );
    }
  };
}

interface RequestChecks {
  operation: Operation;
  checks: ReadonlyMap<string, ValidateFunction>;
  media: ReadonlyMap<string, ValidateFunction | undefined>;
  required: boolean;
  allowUnknown: boolean;
}

function compileRequest({
  operation,
  checks,
  media,
  required,
  allowUnknown,
}: RequestChecks): ValidateRequest {
  function invalid(status: number, issues: ValidationIssue[]): RequestResult {
    return { kind: 'invalid', operation, error: new ValidationError(status, issues) };
  }

  return function validateRequest(request, decoded, basePath) {
    const headers = normalizeHeaders(request);
    const type = parseContentType(headers['content-type']);
    if (request.body !== undefined && !media.has(type)) {
      return invalid(415, [
        {
          in: 'header',
          path: '/content-type',
          code: 'unsupported_media_type',
          message: 'Expected a declared JSON media type',
        },
      ]);
    }

    const path: Record<string, unknown> = { ...decoded };
    for (const [name, validate] of checks) {
      const parameter = { value: Object.hasOwn(path, name) ? path[name] : undefined };
      if (!validate(parameter)) {
        const pointer = appendPointer('', name);
        return invalid(400, schemaIssues(validate, 'path', pointer));
      }
      path[name] = parameter.value;
    }

    const query = new URLSearchParams(request.query);
    const first = query.keys().next();
    if (!allowUnknown && !first.done) {
      return invalid(400, [
        {
          in: 'query',
          path: appendPointer('', first.value),
          code: 'unknown_parameter',
          message: 'Undeclared query parameter',
        },
      ]);
    }

    const body = { value: structuredClone(request.body) };
    if (body.value === undefined && required) {
      return invalid(400, [
        { in: 'body', path: '', code: 'required', message: 'Missing request body' },
      ]);
    }
    const validate = media.get(type);
    if (body.value !== undefined && validate && !validate(body)) {
      return invalid(400, schemaIssues(validate, 'body', ''));
    }

    const values = {
      path,
      query: Object.fromEntries(query),
      headers,
      cookies: { ...request.cookies },
      body: body.value,
    };
    return { kind: 'valid', operation, basePath, values };
  };
}

function normalizeHeaders(request: HttpRequest): Record<string, unknown> {
  const headers = new Map<string, unknown>();
  for (const [name, value] of Object.entries(request.headers ?? {})) {
    headers.set(name.toLowerCase(), structuredClone(value));
  }
  return Object.fromEntries(headers);
}

function parseContentType(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  const [type = ''] = value.split(';', 1);
  const trimmed = type.trim();
  return trimmed.toLowerCase();
}

function schemaIssues(
  validate: ValidateFunction,
  location: 'body' | 'path',
  prefix: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const error of validate.errors ?? []) {
    let path = prefix + error.instancePath.slice('/value'.length);
    const property: unknown = error.params.missingProperty ?? error.params.additionalProperty;
    if (typeof property === 'string' && error.instancePath !== '') {
      path = appendPointer(path, property);
    }
    issues.push({
      in: location,
      path,
      code: error.keyword,
      message: 'Value failed schema validation',
    });
  }
  return issues;
}
