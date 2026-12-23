import type { ValidateFunction } from 'ajv/dist/2020.js';

import { createParameterCompiler } from './compile-parameter.ts';
import { ValidationError, type ValidationIssue } from './errors.ts';
import { normalizeHeaders } from './http/headers.ts';
import { compileMedia } from './http/media.ts';
import type { OperationDeclarations, Parameter } from './operations.ts';
import { type PathOrHeaderCheck, validateParameters } from './path-and-header.ts';
import { compileCookies, compileQuery, type FieldCheck } from './query-and-cookie.ts';
import { createCompiler } from './schema/compiler.ts';
import { collectSchemaIssues } from './schema/issues.ts';
import type { Source } from './source.ts';
import type {
  HttpRequest,
  Operation,
  RequestResult,
  ValidateRequestOptions,
  ValidatorOptions,
} from './types.ts';

type ValidateRequest = (
  request: HttpRequest,
  captures: {
    rawParams: Readonly<Record<string, string>>;
    pathParams: Readonly<Record<string, string>>;
  },
  basePath: string,
  readBody: ValidateRequestOptions['readBody'],
) => Promise<RequestResult>;

export function compileRequests(
  documents: Source,
  options: ValidatorOptions,
): (declarations: OperationDeclarations) => ValidateRequest {
  const settings = typeof options.requests === 'object' ? options.requests : {};
  const policy = {
    useDefaults: true,
    allErrors: settings.allErrors ?? false,
    access: { forbidden: 'readOnly' as const, schemas: documents.schemas },
    formats: options.formats,
    validateFormats: options.validateFormats !== false,
    mode: options.validateFormats === 'full' ? ('full' as const) : ('fast' as const),
  };
  const compileParameterValue = createParameterCompiler(documents, policy);
  const compileBody = createCompiler(documents, {
    ...policy,
    coerceTypes: settings.coerceBody ?? false,
    removeAdditional: settings.removeAdditional ?? false,
  });

  return function prepare({ operation, parameters, requestBody, security }) {
    const checks = compileParameterChecks(parameters, compileParameterValue);
    const matchMedia = compileMedia(requestBody?.content, compileBody);
    const apiKeys = collectApiKeyNames(security);
    const allowUnknown =
      operation.definition['x-eov-allow-unknown-query-parameters'] ??
      settings.allowUnknownQueryParameters;

    return compileRequest({
      operation,
      pathChecks: checks.path,
      headerChecks: checks.header,
      queryChecks: checks.query,
      validateCookies: compileCookies(checks.cookie, apiKeys.cookie, policy.allErrors),
      queryKeys: apiKeys.query,
      matchMedia,
      hasBodyDeclaration: requestBody !== undefined,
      required: requestBody?.required === true,
      allowUnknown: allowUnknown === true,
      allErrors: policy.allErrors,
    });
  };
}

type CompileParameterValue = ReturnType<typeof createParameterCompiler>;
type ParameterValueCheck = ReturnType<CompileParameterValue>;

interface ParameterChecks {
  readonly path: Map<string, PathOrHeaderCheck>;
  readonly header: Map<string, PathOrHeaderCheck>;
  readonly query: Map<string, FieldCheck>;
  readonly cookie: Map<string, FieldCheck>;
}

function compileParameterChecks(
  parameters: OperationDeclarations['parameters'],
  compileParameterValue: CompileParameterValue,
): ParameterChecks {
  const checks: ParameterChecks = {
    path: new Map(),
    header: new Map(),
    query: new Map(),
    cookie: new Map(),
  };
  for (const parameter of parameters) {
    const { definition } = parameter;
    const { name } = definition;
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
    if (definition.in === 'query') {
      checks.query.set(name, compileFieldCheck(definition, check));
      continue;
    }

    if (definition.in === 'cookie') {
      checks.cookie.set(name, compileFieldCheck(definition, check));
      continue;
    }

    if (definition.in === 'path') {
      checks.path.set(name, compilePathOrHeaderCheck(definition, check));
      continue;
    }

    if (header === undefined) {
      throw new TypeError('Unsupported parameter location');
    }

    checks.header.set(header, compilePathOrHeaderCheck(definition, check));
  }
  return checks;
}

function compileFieldCheck(
  definition: Parameter['definition'],
  check: ParameterValueCheck,
): FieldCheck {
  const { style } = definition;
  const isCookie = definition.in === 'cookie';
  if (isCookie && style !== undefined && style !== 'form') {
    throw new TypeError('Cookie parameters require form style');
  }

  const isDelimited = style === 'spaceDelimited' || style === 'pipeDelimited';
  if (style !== undefined && style !== 'form' && style !== 'deepObject' && !isDelimited) {
    throw new TypeError('Unsupported query parameter style');
  }

  if (isDelimited && check.kind === 'scalar') {
    throw new TypeError('Delimited query parameters require an array or object');
  }

  if (style === 'deepObject' && (check.kind !== 'object' || definition.explode === false)) {
    throw new TypeError('deepObject requires an exploded object');
  }

  return {
    ...check,
    style: style ?? 'form',
    explode: isDelimited ? definition.explode === true : definition.explode !== false,
    allowEmpty: isCookie || definition.allowEmptyValue === true,
    allowReserved: isCookie || definition.allowReserved === true,
  };
}

function compilePathOrHeaderCheck(
  definition: Parameter['definition'],
  check: ParameterValueCheck,
): PathOrHeaderCheck {
  const style = definition.style ?? 'simple';
  if (definition.in === 'header' && style !== 'simple') {
    throw new TypeError('Only simple header parameters are supported');
  }

  if (style !== 'simple' && style !== 'label' && style !== 'matrix') {
    throw new TypeError('Unsupported path parameter style');
  }

  return { ...check, style, explode: definition.explode === true };
}

function collectApiKeyNames(security: OperationDeclarations['security']): {
  cookie: Set<string>;
  query: Set<string>;
} {
  const names = { cookie: new Set<string>(), query: new Set<string>() };
  for (const group of security) {
    for (const { scheme } of group) {
      if (scheme.type === 'apiKey' && scheme.in === 'cookie' && typeof scheme.name === 'string') {
        names.cookie.add(scheme.name);
      }
      if (scheme.type === 'apiKey' && scheme.in === 'query' && typeof scheme.name === 'string') {
        names.query.add(scheme.name);
      }
    }
  }
  return names;
}

interface RequestChecks {
  validateCookies: ReturnType<typeof compileCookies>;
  queryKeys: ReadonlySet<string>;
  queryChecks: ReadonlyMap<string, FieldCheck>;
  operation: Operation;
  pathChecks: ReadonlyMap<string, PathOrHeaderCheck>;
  headerChecks: ReadonlyMap<string, PathOrHeaderCheck>;
  matchMedia: ReturnType<typeof compileMedia>;
  hasBodyDeclaration: boolean;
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
  matchMedia,
  hasBodyDeclaration,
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
    const header = normalized['content-type'];
    const media = matchMedia(header);
    const needsMedia =
      readBody !== undefined ||
      request.body !== undefined ||
      (hasBodyDeclaration && header !== undefined);
    if (needsMedia && !media) {
      return invalid(415, [
        {
          in: 'header',
          path: '/content-type',
          code: 'unsupported_media_type',
          message: 'Expected a declared request media type',
        },
      ]);
    }

    let input = request.body;
    if (readBody && media) {
      try {
        input = await readBody(media.type, media.charset);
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

    const body = validateBody(input, media?.validate, required, issues);
    if (issues.length) {
      return invalid(400, issues);
    }

    const values = { path, query, headers, cookies, body };
    return { kind: 'valid', operation, basePath, values };
  };
}

// Defaults, coercion and removeAdditional change the value, so validate a copy.
function validateBody(
  input: unknown,
  validate: ValidateFunction | undefined,
  required: boolean,
  issues: ValidationIssue[],
): unknown {
  const body = { value: structuredClone(input) };
  if (body.value === undefined && required) {
    issues.push({ in: 'body', path: '', code: 'required', message: 'Missing request body' });
  }

  if (body.value !== undefined && validate && !validate(body)) {
    collectSchemaIssues(issues, validate, 'body', '');
  }

  return body.value;
}
