import { ValidationError } from '../../core/errors.ts';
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

type HandlerOf<T> = (values: RequestValues | undefined) => T | Promise<T>;
export type Handler = HandlerOf<Response>;
interface Call {
  context: unknown;
  /** The percent-encoded path the framework routes on. Defaults to the URL's path. */
  path?: string;
  cache?: BodyCache;
  /** Headers set before validation, which rejections keep. */
  baseHeaders?: Headers;
}
/** The handler returns undefined when the framework has no response to check. */
type Run = <T extends Response | undefined>(
  request: Request,
  handler: HandlerOf<T>,
  call: Call,
) => Promise<T | Response>;

export async function compileWeb(spec: OpenApiDocument, options: WebOptions): Promise<Run> {
  const { maxRequestBodyBytes, maxResponseBodyBytes, ...settings } = options;
  const limit = resolveLimit(maxRequestBodyBytes);
  const responseLimit = resolveLimit(maxResponseBodyBytes, 'maxResponseBodyBytes');
  const exchange = await compileExchange(spec, settings);

  return async function run(request, handler, { context, path, cache, baseHeaders }) {
    const input = toHttpRequest(request, path);
    const requestOptions = request.body
      ? {
          context,
          readBody: createBodyReader(request, limit, cache),
          hasBody: () => hasRequestBody(request, cache),
        }
      : { context };
    const result = await exchange.validateRequest(input, requestOptions);
    if (result.kind === 'invalid') {
      return errorResponse(result.error, baseHeaders);
    }

    const values = result.kind === 'valid' ? result.values : undefined;
    const response = await handler(values);
    if (!response || !settings.validateResponses || result.kind === 'skipped') {
      return response;
    }

    const headers = collectFields(response.headers);
    // Hono answers HEAD with the GET handler. Servers drop the body, as Express does.
    const hasBody = response.body !== null && request.method !== 'HEAD';
    const prepared = exchange.prepareResponse(
      result.operation,
      { status: response.status, headers },
      hasBody,
    );
    const checked = await validateResponse(prepared, response, responseLimit);
    return checked instanceof ValidationError ? errorResponse(checked, baseHeaders) : checked;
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

// Read only when the headers leave it unclear: Node servers expose a stream for every POST.
async function hasRequestBody(request: Request, cache?: BodyCache): Promise<boolean> {
  if (isBodyAnnounced(request.headers)) {
    return true;
  }

  const cached = await readCache(cache);
  if (cached) {
    return cached.byteLength > 0;
  }

  const { body } = request;
  if (!body || request.bodyUsed || body.locked) {
    return true;
  }

  const chunks: AsyncIterable<Uint8Array> = body;
  for await (const chunk of chunks) {
    if (chunk.byteLength > 0) {
      return true;
    }
  }

  // The stream is spent, so let Hono's own body methods read the empty body.
  if (cache) {
    Object.assign(cache, { arrayBuffer: Promise.resolve(new ArrayBuffer(0)) });
  }
  return false;
}

function isBodyAnnounced(headers: Headers): boolean {
  const length = headers.get('content-length');
  return length === null ? headers.has('content-type') : length !== '0';
}

async function readCache(cache?: BodyCache): Promise<ArrayBuffer | undefined> {
  if (cache?.arrayBuffer !== undefined) {
    return cache.arrayBuffer;
  }

  if (cache?.text === undefined) {
    return undefined;
  }

  const text = await cache.text;
  return new TextEncoder().encode(text).buffer;
}

async function readInput(request: Request, limit: number, cache?: BodyCache): Promise<ArrayBuffer> {
  const bytes = await readCache(cache);
  if (bytes) {
    if (bytes.byteLength > limit) {
      throw bodyError(413, 'body_too_large');
    }

    return bytes;
  }

  const { body } = request;
  if (!body || request.bodyUsed || body.locked) {
    throw bodyError(400, 'body_consumed');
  }

  const input = await readBytes(body, limit);
  if (cache) {
    Object.assign(cache, { arrayBuffer: Promise.resolve(input) });
  }
  return input;
}
