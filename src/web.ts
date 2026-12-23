import { bodyError, resolveParser, readBytes, resolveLimit } from './body.ts';
import { parseCookies } from './cookies.ts';
import type { OpenApiDocument, RequestValues, ValidatorOptions } from './core/types.ts';
import { compileExchange } from './core/validator.ts';
import { errorResponse, validateResponse } from './web-response.ts';

export interface WebOptions extends ValidatorOptions {
  /** Maximum request body size in bytes. Defaults to 1 MiB. */
  readonly maxBodyBytes?: number;
  /** Maximum bytes buffered per checked response. Defaults to 1 MiB. */
  readonly maxResponseBytes?: number;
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
  const { maxBodyBytes, maxResponseBytes, ...settings } = options;
  const limit = resolveLimit(maxBodyBytes);
  const responseLimit = resolveLimit(maxResponseBytes, 'maxResponseBytes');
  const exchange = await compileExchange(spec, settings);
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
    const result = await exchange.validator.validateRequest(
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
    const headers = collectResponseHeaders(response.headers);
    const prepared = exchange.prepareResponse(
      result.operation,
      { status: response.status, headers },
      response.body !== null,
    );
    return validateResponse(prepared, response, responseLimit);
  };
}

function collectResponseHeaders(headers: Headers): Record<string, string | string[]> {
  const values = new Map<string, string | string[]>();
  for (const [name, value] of headers) {
    const previous = values.get(name);
    if (previous === undefined) {
      values.set(name, value);
    } else if (typeof previous === 'string') {
      values.set(name, [previous, value]);
    } else {
      previous.push(value);
    }
  }
  return Object.fromEntries(values);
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
