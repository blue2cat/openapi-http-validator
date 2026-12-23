import type { Source } from './documents/source.ts';
import { ValidationError, type ValidationIssue } from './errors.ts';
import { normalizeHeaders } from './http/headers.ts';
import { compileMedia } from './http/media.ts';
import type { Content, OperationDeclarations, Parameter } from './operations.ts';
import { createParameterCompiler } from './parameters/compile.ts';
import { type PathOrHeaderCheck, validateParameters } from './parameters/path-and-header.ts';
import { createCompiler } from './schema/compiler.ts';
import { collectSchemaIssues } from './schema/issues.ts';
import type { HeaderValues, HttpResponse, ResponseResult, ValidatorOptions } from './types.ts';

export type PreparedResponse =
  | ResponseResult
  | {
      readonly kind: 'body';
      readonly type: string;
      readonly charset: string | undefined;
      validateBody(body: unknown): ResponseResult;
    };

type PrepareResponse = (
  response: Pick<HttpResponse, 'status' | 'headers'>,
  hasBody: boolean,
) => PreparedResponse;

interface ResponseCheck {
  headers: ReadonlyMap<string, PathOrHeaderCheck>;
  hasContent: boolean;
  fallback: string | undefined;
  matchMedia: ReturnType<typeof compileMedia>;
}

export function compileResponses(
  documents: Source,
  options: ValidatorOptions,
): (declarations: OperationDeclarations) => PrepareResponse {
  const { formats, responses, validateFormats } = options;
  const settings = typeof responses === 'object' ? responses : {};
  const { allErrors = false, coerceBody = false, removeAdditional = false } = settings;
  const policy = {
    allErrors,
    access: { forbidden: 'writeOnly' as const, schemas: documents.schemas },
    formats,
    validateFormats: validateFormats !== false,
    mode: validateFormats === 'full' ? ('full' as const) : ('fast' as const),
  };
  const compileHeader = createParameterCompiler(documents, policy);
  const compileBody = createCompiler(documents, {
    ...policy,
    coerceTypes: coerceBody,
    removeAdditional,
  });

  return function prepare({ operation, responses: declarations }) {
    const checks = new Map<string, ResponseCheck>();
    for (const [status, { headers, content }] of declarations) {
      checks.set(status, {
        headers: compileHeaders(headers, compileHeader),
        hasContent: content.size > 0,
        fallback: resolveFallback(content),
        matchMedia: compileMedia(content, compileBody),
      });
    }

    return compileResponse(checks, { method: operation.method, allErrors });
  };
}

function compileHeaders(
  declarations: ReadonlyMap<string, Parameter>,
  compileHeader: ReturnType<typeof createParameterCompiler>,
): ReadonlyMap<string, PathOrHeaderCheck> {
  const headers = new Map<string, PathOrHeaderCheck>();
  for (const [name, header] of declarations) {
    const { style, explode } = header.definition;
    if (style !== undefined && style !== 'simple') {
      throw new TypeError('Only simple response headers are supported');
    }

    const check = compileHeader(header);
    headers.set(name, { ...check, style: 'simple', explode: explode === true });
  }
  return headers;
}

function compileResponse(
  checks: ReadonlyMap<string, ResponseCheck>,
  { method, allErrors }: { method: string; allErrors: boolean },
): PrepareResponse {
  return function prepareResponse(response, hasBody) {
    const { status } = response;
    const check = matchResponse(checks, status);
    const issues: ValidationIssue[] = [];
    if (!check) {
      return invalid(issues, 'no_response_schema');
    }

    const headers = normalizeHeaders(response);
    validateParameters(
      { location: 'header', checks: check.headers, raw: headers, allErrors },
      issues,
    );
    if (issues.length && !allErrors) {
      return invalid(issues);
    }

    const noBody = method === 'HEAD' || isBodylessStatus(status) || !check.hasContent;
    if (noBody) {
      if (hasBody) {
        return invalid(issues, 'unexpected_body');
      }

      return issues.length ? invalid(issues) : { kind: 'valid', headers, body: undefined };
    }

    if (!hasBody) {
      return invalid(issues, 'required');
    }

    return prepareBody(check, headers, issues);
  };
}

function matchResponse(
  checks: ReadonlyMap<string, ResponseCheck>,
  status: number,
): ResponseCheck | undefined {
  if (!Number.isInteger(status) || status < 100 || status > 599) {
    return undefined;
  }

  const exact = String(status);
  return checks.get(exact) ?? checks.get(exact[0] + 'XX') ?? checks.get('default');
}

function resolveFallback(content: Content): string | undefined {
  if (content.size !== 1) {
    return undefined;
  }

  const [name] = content.keys();
  return name;
}

function isBodylessStatus(status: number): boolean {
  return status < 200 || status === 204 || status === 205 || status === 304;
}

function prepareBody(
  check: ResponseCheck,
  headers: HeaderValues,
  issues: ValidationIssue[],
): PreparedResponse {
  const { fallback, matchMedia } = check;
  const actual = headers['content-type'];
  const media = matchMedia(actual ?? fallback);
  if (!media) {
    return invalid(issues, 'no_response_schema');
  }

  const { type, charset, validate } = media;
  const checked = actual === undefined ? { ...headers, 'content-type': fallback } : headers;
  return {
    kind: 'body',
    type,
    charset,
    validateBody(body) {
      const copy = { value: structuredClone(body) };
      if (validate && !validate(copy)) {
        collectSchemaIssues(issues, validate, 'response', '');
      }

      if (issues.length) {
        return invalid(issues);
      }

      return { kind: 'valid', headers: checked, body: copy.value };
    },
  };
}

function invalid(
  issues: ValidationIssue[],
  code?: 'required' | 'unexpected_body' | 'no_response_schema',
): ResponseResult {
  if (code) {
    const messages = {
      required: 'Missing response body',
      unexpected_body: 'Unexpected response body',
      no_response_schema: 'Undeclared response status or media type',
    };
    issues.push({ in: 'response', path: '', code, message: messages[code] });
  }

  return { kind: 'invalid', error: new ValidationError(500, issues) };
}
