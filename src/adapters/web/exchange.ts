import { parseCookies } from '../../core/http/cookies.ts';
import { collectFields } from '../../core/http/fields.ts';
import type {
  HttpRequest,
  OpenApiDocument,
  RequestValues,
  ValidatorOptions,
} from '../../core/types.ts';
import { compileExchange } from '../../core/validator.ts';
import { bodyError, resolveParser, readBytes, resolveLimit } from '../shared/body.ts';
import { errorResponse, validateResponse } from './response.ts';

export interface WebOptions extends ValidatorOptions {
  /** Maximum request body size in bytes. Defaults to 1 MiB. */
  readonly maxRequestBodyBytes?: number;
  /** Maximum bytes buffered per checked response. Defaults to 1 MiB. */
  readonly maxResponseBodyBytes?: number;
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
  const { maxRequestBodyBytes, maxResponseBodyBytes, ...settings } = options;
  const limit = resolveLimit(maxRequestBodyBytes);
  const responseLimit = resolveLimit(maxResponseBodyBytes, 'maxResponseBodyBytes');
  const exchange = await compileExchange(spec, settings);

  return async function run(request, handler, { context, path, cache }) {
    const input = toHttpRequest(request, path);
    const requestOptions = request.body
      ? { context, readBody: createBodyReader(request, limit, cache) }
      : { context };
    const result = await exchange.validator.validateRequest(input, requestOptions);
    if (result.kind === 'invalid') {
      return errorResponse(result.error);
    }

    const values = result.kind === 'valid' ? result.values : undefined;
    const response = await handler(values);
    if (!settings.validateResponses || result.kind === 'skipped') {
      return response;
    }

    const headers = collectFields(response.headers);
    const hasBody = response.body !== null;
    const prepared = exchange.prepareResponse(
      result.operation,
      { status: response.status, headers },
      hasBody,
    );
    return validateResponse(prepared, response, responseLimit);
  };
}

function toHttpRequest(request: Request, path: string | undefined): HttpRequest {
  const { method, url, headers } = request;
  const { pathname, search } = new URL(url);
  return {
    method,
    path: path ?? pathname,
    query: search.slice(1),
    headers: Object.fromEntries(headers),
    cookies: parseCookies(headers.get('cookie')),
  };
}

function createBodyReader(request: Request, limit: number, cache: BodyCache | undefined) {
  return async function readBody(type: string, charset?: string) {
    const encoding = request.headers.get('content-encoding');
    const parse = resolveParser(type, charset, encoding);
    const bytes = await readInput(request, limit, cache);
    return parse(bytes);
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

  const { body } = request;
  if (!body || request.bodyUsed || body.locked) {
    throw bodyError(400, 'body_consumed');
  }

  const bytes = await readBytes(body, limit);
  if (cache) {
    Object.assign(cache, { arrayBuffer: Promise.resolve(bytes) });
  }
  return bytes;
}
