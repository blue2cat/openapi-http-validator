import type { ValidateFunction } from 'ajv/dist/2020.js';

import { type Documents, formatLocation, isList, isRecord, type Located } from './documents.ts';
import { ValidationError, type ValidationIssue } from './errors.ts';
import { appendPointer } from './json-pointer.ts';
import type { OperationDeclarations } from './operations.ts';
import type { ParameterCheck } from './parameter-value.ts';
import { type PathOrHeaderCheck, validateParameters } from './path-and-header.ts';
import { compileCookies, compileQuery, type FieldCheck } from './query-and-cookie.ts';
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
  captures: {
    rawParams: Readonly<Record<string, string>>;
    pathParams: Readonly<Record<string, string>>;
  },
  basePath: string,
  readBody: (() => Promise<unknown>) | undefined,
) => Promise<RequestResult>;

export function compileRequests(
  documents: Documents,
  options: ValidatorOptions,
): (declarations: OperationDeclarations) => ValidateRequest {
  const schemas = new Map<string, Located>();
  for (const entry of documents.schemaEntries) {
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
  const compileJson = createCompiler(documents, { ...policy, coerceTypes: false });
  const compileBody = createCompiler(documents, {
    ...policy,
    coerceTypes: settings.coerceBody ?? false,
    removeAdditional: settings.removeAdditional ?? false,
  });

  function compileParameterValue({
    definition,
    schema,
    content,
  }: OperationDeclarations['parameters'][number]): ParameterCheck & ParameterShape {
    const required = definition.in === 'path' || definition.required === true;
    if (definition.content === undefined) {
      if (!schema) {
        throw new TypeError('Expected a parameter schema or content');
      }
      const shape = resolveShape(schemas, schema);
      const validate = compileParameter(schema);
      return { ...shape, required, validate, json: false };
    }

    const [entry] = content;
    const hasSerialization = definition.style !== undefined || definition.explode !== undefined;
    if (!entry || content.size !== 1 || schema || hasSerialization) {
      throw new TypeError('Expected one parameter media type without schema, style or explode');
    }
    const [mediaType, media] = entry;
    const type = parseDeclaredMediaType(mediaType);
    const json = isJson(type);
    if (!json && type !== 'text/plain') {
      throw new TypeError('Unsupported parameter media type');
    }
    const compile = json ? compileJson : compileParameter;
    const validate = media.schema && compile(media.schema);
    // Content occupies one field even when the decoded value is an array or object.
    return { kind: 'scalar', properties: new Set(), additional: false, required, validate, json };
  }

  return function prepare({ operation, parameters: declarations, requestBody, security }) {
    const cookieChecks = new Map<string, FieldCheck>();
    const queryChecks = new Map<string, FieldCheck>();
    const pathChecks = new Map<string, PathOrHeaderCheck>();
    const headerChecks = new Map<string, PathOrHeaderCheck>();
    for (const parameter of declarations) {
      const { definition } = parameter;
      const { name, style } = definition;
      const header =
        definition.in === 'header' && typeof name === 'string' ? name.toLowerCase() : undefined;
      // OpenAPI says these declarations SHALL be ignored. Media and security checks cover them.
      if (header === 'accept' || header === 'content-type' || header === 'authorization') {
        continue;
      }
      if (typeof name !== 'string') {
        throw new TypeError('Expected a named parameter');
      }
      const check = compileParameterValue(parameter);
      if (definition.in === 'query' || definition.in === 'cookie') {
        const isCookie = definition.in === 'cookie';
        if (isCookie && style !== undefined && style !== 'form') {
          throw new TypeError('Cookie parameters require form style');
        }
        const delimited = style === 'spaceDelimited' || style === 'pipeDelimited';
        if (style !== undefined && style !== 'form' && style !== 'deepObject' && !delimited) {
          throw new TypeError('Unsupported query parameter style');
        }
        if (delimited && check.kind === 'scalar') {
          throw new TypeError('Delimited query parameters require an array or object');
        }
        if (style === 'deepObject' && (check.kind !== 'object' || definition.explode === false)) {
          throw new TypeError('deepObject requires an exploded object');
        }
        const checks = isCookie ? cookieChecks : queryChecks;
        checks.set(name, {
          ...check,
          style: style ?? 'form',
          explode: delimited ? definition.explode === true : definition.explode !== false,
          allowEmpty: isCookie || definition.allowEmptyValue === true,
          allowReserved: isCookie || definition.allowReserved === true,
        });
        continue;
      }
      if (definition.in !== 'path' && definition.in !== 'header') {
        throw new TypeError('Unsupported parameter location');
      }
      const serialization = style ?? 'simple';
      if (header !== undefined && serialization !== 'simple') {
        throw new TypeError('Only simple header parameters are supported');
      }
      if (serialization !== 'simple' && serialization !== 'label' && serialization !== 'matrix') {
        throw new TypeError('Unsupported path parameter style');
      }
      const checks = header === undefined ? pathChecks : headerChecks;
      checks.set(header ?? name, {
        ...check,
        style: serialization,
        explode: definition.explode === true,
      });
    }

    const media = new Map<string, ValidateFunction | undefined>();
    for (const [name, declaration] of requestBody?.content ?? []) {
      const type = parseDeclaredMediaType(name);
      if (!isJson(type)) {
        throw new TypeError('Only JSON request media types are supported');
      }
      if (media.has(type)) {
        throw new TypeError(`Duplicate request media type ${name}`);
      }
      const validate = declaration.schema && compileBody(declaration.schema);
      media.set(type, validate);
    }

    const cookieKeys = new Set<string>();
    const queryKeys = new Set<string>();
    for (const group of security) {
      for (const { scheme } of group) {
        if (scheme.type === 'apiKey' && scheme.in === 'cookie' && typeof scheme.name === 'string') {
          cookieKeys.add(scheme.name);
        }
        if (scheme.type === 'apiKey' && scheme.in === 'query' && typeof scheme.name === 'string') {
          queryKeys.add(scheme.name);
        }
      }
    }
    const allowUnknown =
      operation.definition['x-eov-allow-unknown-query-parameters'] ??
      settings.allowUnknownQueryParameters;
    return compileRequest({
      operation,
      pathChecks,
      headerChecks,
      queryChecks,
      validateCookies: compileCookies(cookieChecks, cookieKeys, policy.allErrors),
      queryKeys,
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

interface ParameterShape {
  kind: 'scalar' | 'array' | 'object';
  properties: Set<string>;
  additional: boolean;
}

function resolveShape(schemas: ReadonlyMap<string, Located>, schema: Located): ParameterShape {
  const shape: ParameterShape = { kind: 'scalar', properties: new Set(), additional: false };
  const visited = new Set<string>();

  function visit(at: Located): void {
    const location = formatLocation(at);
    if (!isRecord(at.value) || visited.has(location)) {
      return;
    }
    visited.add(location);
    const declared = at.value.type;
    const types = isList(declared) ? declared : [declared];
    for (const type of types) {
      if (type === 'array' || type === 'object') {
        shape.kind = type;
      }
    }
    if (isRecord(at.value.properties)) {
      for (const name of Object.keys(at.value.properties)) {
        shape.properties.add(name);
      }
    }
    const additional = at.value.additionalProperties;
    shape.additional ||= additional === true || isRecord(additional);

    const target = resolvePointerReference(schemas, at);
    if (target) {
      visit(target);
    }
    for (const keyword of ['allOf', 'anyOf', 'oneOf']) {
      const branches = at.value[keyword];
      if (!isList(branches)) {
        continue;
      }
      const keywordPointer = appendPointer(at.pointer, keyword);
      for (const [index, value] of branches.entries()) {
        const pointer = appendPointer(keywordPointer, index);
        visit({ url: at.url, pointer, value });
      }
    }
  }

  visit(schema);
  return shape;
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

interface RequestChecks {
  validateCookies: ReturnType<typeof compileCookies>;
  queryKeys: ReadonlySet<string>;
  queryChecks: ReadonlyMap<string, FieldCheck>;
  operation: Operation;
  pathChecks: ReadonlyMap<string, PathOrHeaderCheck>;
  headerChecks: ReadonlyMap<string, PathOrHeaderCheck>;
  media: ReadonlyMap<string, ValidateFunction | undefined>;
  required: boolean;
  allowUnknown: boolean;
  allErrors: boolean;
}

function compileRequest({
  operation,
  pathChecks,
  headerChecks,
  queryChecks,
  queryKeys,
  validateCookies,
  media,
  required,
  allowUnknown,
  allErrors,
}: RequestChecks): ValidateRequest {
  function invalid(status: number, issues: ValidationIssue[]): RequestResult {
    return { kind: 'invalid', operation, error: new ValidationError(status, issues) };
  }

  const validateQuery = compileQuery(queryChecks, queryKeys, { allowUnknown, allErrors });

  return async function validateRequest(request, captures, basePath, readBody) {
    const normalized = normalizeHeaders(request);
    const type = parseContentType(normalized['content-type']);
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
    const path = validateParameters(
      {
        location: 'path',
        checks: pathChecks,
        raw: captures.rawParams,
        decoded: captures.pathParams,
        allErrors,
      },
      issues,
    );
    if (issues.length && !allErrors) {
      return invalid(400, issues);
    }

    const query = validateQuery(request.query, issues);
    if (issues.length && !allErrors) {
      return invalid(400, issues);
    }

    const headers = validateParameters(
      { location: 'header', checks: headerChecks, raw: normalized, allErrors },
      issues,
    );
    if (issues.length && !allErrors) {
      return invalid(400, issues);
    }

    const cookies = validateCookies(request.cookies, normalized.cookie, issues);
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
      cookies,
      body: body.value,
    };
    return { kind: 'valid', operation, basePath, values };
  };
}
