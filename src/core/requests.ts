import { createParameterCompiler } from './compile-parameter.ts';
import { ValidationError, type ValidationIssue } from './errors.ts';
import { normalizeHeaders } from './http/headers.ts';
import { compileMedia } from './http/media.ts';
import type { OperationDeclarations } from './operations.ts';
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

    const matchMedia = compileMedia(requestBody?.content, compileBody);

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
      matchMedia,
      hasBodyDeclaration: requestBody !== undefined,
      required: requestBody?.required === true,
      allowUnknown: allowUnknown === true,
      allErrors: policy.allErrors,
    });
  };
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

    const body = { value: structuredClone(input) };
    const validate = media?.validate;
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
