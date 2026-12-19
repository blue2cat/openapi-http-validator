import type { ValidateFunction } from 'ajv/dist/2020.js';

import {
  childSchemas,
  DocumentError,
  type Documents,
  formatLocation,
  isList,
  isRecord,
  type Located,
  type SchemaEntry,
} from './documents.ts';
import { ValidationError, type ValidationIssue } from './errors.ts';
import { appendPointer } from './json-pointer.ts';
import type { OperationDeclarations } from './operations.ts';
import { compileContext, compileValue } from './schema-context.ts';
import type { HttpRequest, Operation, RequestResult, ValidatorOptions } from './types.ts';

const jsonSuffix = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*\+json$/;

type ValidateRequest = (
  request: HttpRequest,
  path: Readonly<Record<string, string>>,
  basePath: string,
) => RequestResult;

export function compileRequests(
  documents: Documents,
  options: ValidatorOptions,
): (declarations: OperationDeclarations) => ValidateRequest {
  const schemas = new Map<string, Located>();
  for (const entry of documents.schemaEntries) {
    checkSchema(entry);
    schemas.set(formatLocation(entry), entry);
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
    const pathChecks = new Map<string, ValidateFunction>();
    for (const { definition, schema } of declarations) {
      if (definition.in !== 'path' || typeof definition.name !== 'string' || !schema) {
        throw new TypeError('Only schema-based path parameters are supported');
      }
      if (definition.style !== undefined && definition.style !== 'simple') {
        throw new TypeError('Only simple path parameters are supported');
      }
      if (hasStructuredType(schemas, schema, new Set())) {
        throw new TypeError('Only scalar path parameters are supported');
      }
      const validate = compileParameter(schema);
      pathChecks.set(definition.name, validate);
    }

    const media = new Map<string, ValidateFunction | undefined>();
    for (const [name, declaration] of requestBody?.content ?? []) {
      const type = parseDeclaredMediaType(name);
      if (type !== 'application/json' && !jsonSuffix.test(type)) {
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
      media,
      required: requestBody?.required === true,
      allowUnknown: allowUnknown === true,
      allErrors: policy.allErrors,
    });
  };
}

// The body arrives parsed, so a charset doesn't change how it validates.
// Other parameters would need matching that isn't implemented yet.
function parseDeclaredMediaType(name: string): string {
  const [essence = '', ...parameters] = name.split(';');
  for (const parameter of parameters) {
    const [key = ''] = parameter.split('=', 1);
    const normalizedKey = key.trim().toLowerCase();
    if (normalizedKey !== 'charset') {
      throw new TypeError(`Unsupported media type parameter in ${name}`);
    }
  }

  const trimmed = essence.trim();
  return trimmed.toLowerCase();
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

const structuredTypes: ReadonlySet<unknown> = new Set(['array', 'object']);
const compositions = ['allOf', 'anyOf', 'oneOf'];

// Simple-style arrays and objects need parsing that isn't implemented yet.
function hasStructuredType(
  schemas: ReadonlyMap<string, Located>,
  at: Located,
  visited: Set<string>,
): boolean {
  const location = formatLocation(at);
  if (!isRecord(at.value) || visited.has(location)) {
    return false;
  }
  visited.add(location);

  const declared = at.value.type;
  const types = isList(declared) ? declared : [declared];
  if (types.some((type) => structuredTypes.has(type))) {
    return true;
  }

  const target = resolvePointerReference(schemas, at);
  if (target !== undefined && hasStructuredType(schemas, target, visited)) {
    return true;
  }

  for (const keyword of compositions) {
    const branches = at.value[keyword];
    if (!isList(branches)) {
      continue;
    }

    const keywordPointer = appendPointer(at.pointer, keyword);
    for (const [index, value] of branches.entries()) {
      const branch = { url: at.url, pointer: appendPointer(keywordPointer, index), value };
      if (hasStructuredType(schemas, branch, visited)) {
        return true;
      }
    }
  }

  return false;
}

// Anchors and references relative to an embedded `$id` are left to the compiler.
function resolvePointerReference(
  schemas: ReadonlyMap<string, Located>,
  at: Located,
): Located | undefined {
  const ref = isRecord(at.value) ? at.value.$ref : undefined;
  if (typeof ref !== 'string' || !URL.canParse(ref, at.url)) {
    return undefined;
  }

  const target = new URL(ref, at.url);
  const pointer = decodeURIComponent(target.hash.slice(1));
  target.hash = '';
  const location = formatLocation({ url: target.href, pointer });
  return schemas.get(location);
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
  pathChecks: ReadonlyMap<string, ValidateFunction>;
  media: ReadonlyMap<string, ValidateFunction | undefined>;
  required: boolean;
  allowUnknown: boolean;
  allErrors: boolean;
}

function compileRequest({
  operation,
  pathChecks,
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

    const issues: ValidationIssue[] = [];
    const path = validatePath(decoded, issues);
    if (issues.length && !allErrors) {
      return invalid(400, issues);
    }

    const query = new URLSearchParams(request.query);
    if (!allowUnknown) {
      collectUnknownParameters(query, issues);
      if (issues.length && !allErrors) {
        return invalid(400, issues);
      }
    }

    const body = { value: structuredClone(request.body) };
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

function collectSchemaIssues(
  issues: ValidationIssue[],
  validate: ValidateFunction,
  location: 'body' | 'path',
  prefix: string,
): void {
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
}
