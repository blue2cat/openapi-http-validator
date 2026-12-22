import { bodyError, resolveParser, readBytes, resolveLimit, staleBodyHeaders } from './body.ts';
import { parseCookies } from './cookies.ts';
import { ValidationError } from './core/errors.ts';
import type {
  OpenApiDocument,
  RequestValues,
  ValidatorOptions,
  Validator,
  Operation,
} from './core/types.ts';
import { createValidator } from './core/validator.ts';

export interface WebOptions extends ValidatorOptions {
  /** Maximum request body size in bytes. Defaults to 1 MiB. */
  readonly maxBodyBytes?: number;
}

export interface BodyCache {
  text?: string | Promise<string>;
  arrayBuffer?: ArrayBuffer | Promise<ArrayBuffer>;
}

export type Handler = (values: RequestValues | undefined) => Response | Promise<Response>;
interface Call {
  context: unknown;
  /** The percent-encoded path the framework routes on. Defaults to the URL's path. */
  path?: string;
  cache?: BodyCache;
}
type Run = (request: Request, handler: Handler, call: Call) => Promise<Response>;

export async function compileWeb(spec: OpenApiDocument, options: WebOptions): Promise<Run> {
  const { maxBodyBytes, ...settings } = options;
  const limit = resolveLimit(maxBodyBytes);
  const validator = await createValidator(spec, settings);
  return async function run(request, handler, { context, path, cache }) {
    const url = new URL(request.url);
    const input = {
      method: request.method,
      path: path ?? url.pathname,
      query: url.search.slice(1),
      headers: Object.fromEntries(request.headers),
      cookies: parseCookies(request.headers.get('cookie')),
    };
    const readBody = async (type: string, charset?: string) => {
      const encoding = request.headers.get('content-encoding');
      const parse = resolveParser(type, charset, encoding);
      const bytes = await readInput(request, limit, cache);
      return parse(bytes);
    };
    const result = await validator.validateRequest(
      input,
      request.body ? { context, readBody } : { context },
    );
    if (result.kind === 'invalid') {
      return errorResponse(result.error);
    }
    const response = await handler(result.kind === 'valid' ? result.values : undefined);
    if (!settings.responses || result.kind === 'skipped') {
      return response;
    }
    return validateResponse(validator, result.operation, response);
  };
}

async function readInput(request: Request, limit: number, cache?: BodyCache): Promise<ArrayBuffer> {
  if (cache?.arrayBuffer !== undefined || cache?.text !== undefined) {
    const bytes = (await cache.arrayBuffer) ?? new TextEncoder().encode(await cache.text).buffer;
    if (bytes.byteLength > limit) {
      throw bodyError(413, 'body_too_large');
    }
    return bytes;
  }
  if (!request.body || request.bodyUsed || request.body.locked) {
    throw bodyError(400, 'body_consumed');
  }
  const bytes = await readBytes(request.body, limit);
  if (cache) {
    Object.assign(cache, { arrayBuffer: Promise.resolve(bytes) });
  }
  return bytes;
}

async function validateResponse(
  validator: Validator,
  operation: Operation,
  response: Response,
): Promise<Response> {
  let body: unknown;
  if (response.body) {
    try {
      body = await response.json();
    } catch {
      return errorResponse(
        new ValidationError(500, [
          { in: 'response', path: '', code: 'malformed_json', message: 'Invalid JSON response' },
        ]),
      );
    }
  }
  const headers = Object.fromEntries(response.headers);
  const result = validator.validateResponse(operation, { status: response.status, headers, body });
  if (result.kind === 'invalid') {
    return errorResponse(result.error);
  }
  if (!response.body) {
    return response;
  }
  const outgoing = new Headers(response.headers);
  const type = result.headers['content-type'];
  if (typeof type === 'string') {
    outgoing.set('content-type', type);
  }
  for (const name of staleBodyHeaders) {
    outgoing.delete(name);
  }
  return Response.json(result.body, {
    status: response.status,
    statusText: response.statusText,
    headers: outgoing,
  });
}

function errorResponse(error: ValidationError): Response {
  const issues = error.issues.map(({ in: location, path, code }) => ({ in: location, path, code }));
  return Response.json({ issues }, { status: error.status, headers: { ...error.headers } });
}
