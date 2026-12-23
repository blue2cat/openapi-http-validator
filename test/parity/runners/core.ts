import { parseCookies } from '../../../src/cookies.ts';
import {
  createValidator,
  type HttpRequest,
  type OpenApiDocument,
  type ValidationIssue,
} from '../../../src/index.ts';
import type { Case, ExpectedIssue } from '../../cases/types.ts';
import {
  deepFreeze,
  fixtureUrl,
  loadDocument,
  lowerCaseKeys,
  type Outcome,
  prop,
  type StartupRejection,
  toWire,
  type WireRequest,
} from '../helpers.ts';
import { startupRejection } from './startup.ts';

/** Runs a case on the core, with no HTTP. Deep-freezes specs, options and requests. */
export async function runCore(c: Case): Promise<Outcome | StartupRejection> {
  const url = fixtureUrl(c.spec);
  const spec = deepFreeze(await loadDocument(url));
  if (!isDocument(spec)) throw new Error(`${c.spec} is not an OpenAPI document`);
  const options = deepFreeze({
    ...c.options,
    baseUrl: url.href,
    readDocument: async (u: string) => deepFreeze(await loadDocument(u)),
  });
  let validator;
  try {
    validator = await createValidator(spec, options);
  } catch (error) {
    return startupRejection(error, c);
  }

  const wire = toWire(c.request);
  const queryStart = wire.url.indexOf('?');
  const request: HttpRequest = deepFreeze({
    method: wire.method,
    path: queryStart === -1 ? wire.url : wire.url.slice(0, queryStart),
    ...(queryStart !== -1 && { query: wire.url.slice(queryStart + 1) }),
    headers: wire.headers,
    cookies: parseCookies(wire.headers.cookie),
    body: parseBody(wire),
  });
  if (c.priorContentType) {
    const prior = await validator.validateRequest(
      deepFreeze({ ...request, headers: { ...wire.headers, 'content-type': c.priorContentType } }),
    );
    if (prior.kind !== 'valid') throw new Error('Expected the prior request to validate');
  }
  const result = await validator.validateRequest(request);

  if (result.kind === 'invalid') {
    return {
      status: result.error.status,
      issues: result.error.issues.map(toExpected),
      validated: undefined,
      route: undefined,
      headers: lowerCaseKeys(result.error.headers ?? {}),
      body: undefined,
    };
  }

  const { status = 200, headers = {}, body } = c.respond ?? {};
  const validated = result.kind === 'valid' ? result.values : undefined;
  const matched = result.kind !== 'skipped';
  const route = matched ? result.basePath + result.operation.path : undefined;
  if (matched && c.options?.responses) {
    const response = { status, headers, body };
    const checked = validator.validateResponse(result.operation, deepFreeze(response), request);
    if (checked.kind === 'invalid') {
      return {
        status: checked.error.status,
        issues: checked.error.issues.map(toExpected),
        validated,
        route,
        headers: lowerCaseKeys(checked.error.headers ?? {}),
        body: undefined,
      };
    }
    const checkedHeaders: Record<string, string> = {};
    for (const [name, value] of Object.entries(checked.headers)) {
      if (value !== undefined) {
        checkedHeaders[name] = typeof value === 'string' ? value : value.join(', ');
      }
    }
    return { status, headers: checkedHeaders, issues: [], validated, route, body: checked.body };
  }
  return { status, headers: lowerCaseKeys(headers), body, issues: [], validated, route };
}

function isDocument(value: unknown): value is OpenApiDocument {
  return typeof prop(value, 'openapi') === 'string';
}

function toExpected({ in: location, path, code }: ValidationIssue): ExpectedIssue {
  return { in: location, path, code };
}

// Parses as the EOV runner's body parsers would.
function parseBody({ headers, body }: WireRequest): unknown {
  if (body === undefined) return undefined;
  const type = headers['content-type']?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (type === 'application/json' || type.endsWith('+json')) return JSON.parse(body) as unknown;
  if (type === 'application/x-www-form-urlencoded') {
    return Object.fromEntries(new URLSearchParams(body));
  }
  return body;
}
