import { bodyError, resolveParser, readBytes, resolveLimit, staleBodyHeaders } from './body.ts';
/* oxlint-disable no-param-reassign -- Express exposes validated values and response hooks through mutable middleware arguments. */
import { parseCookies } from './cookies.ts';
import type {
  HeaderValues,
  HttpRequest,
  OpenApiDocument,
  ValidatorOptions,
  Validator,
  Operation,
} from './core/types.ts';
import { compileValidator } from './core/validator.ts';
import { loadFileSource } from './file-documents.ts';

export interface ExpressOptions extends ValidatorOptions {
  readonly apiSpec: OpenApiDocument | string;
  readonly writeBack?: boolean;
  readonly maxBodyBytes?: number;
}

interface Request {
  app: { enabled(setting: string): boolean };
  originalUrl: string;
  method: string;
  headers: HeaderValues;
  cookies?: Record<string, string>;
  signedCookies?: Record<string, string>;
  body?: unknown;
  params: object;
  readableEnded: boolean;
  readableDidRead?: boolean;
  destroyed?: boolean;
  iterator(options: { destroyOnReturn: boolean }): AsyncIterable<Uint8Array>;
}
interface Response {
  locals: Record<string, unknown>;
  statusCode: number;
  getHeader(name: string): unknown;
  setHeader(name: string, value: string): void;
  removeHeader(name: string): void;
  json: (body?: unknown) => Response;
}
type Next = (error?: unknown) => void;
export interface Middleware {
  (request: Request, response: Response, next: Next): void;
  readonly ready: Promise<Validator>;
}

/** Starts compilation immediately. Await ready before listening to surface startup errors. */
export function middleware(options: ExpressOptions): Middleware {
  const { apiSpec, writeBack = false, maxBodyBytes, ...rest } = options;
  if (typeof writeBack !== 'boolean') {
    throw new TypeError('Invalid writeBack');
  }
  // Express routes case-insensitively by default. Matching paths any other way
  // would let a request skip validation and still reach a documented handler.
  const followsExpressCase = options.caseSensitivePaths === undefined;
  const settings = followsExpressCase ? { ...rest, caseSensitivePaths: false } : rest;
  const limit = resolveLimit(maxBodyBytes);
  const ready = start(apiSpec, settings);
  // A request can arrive long after startup rejected.
  void ready.catch(() => undefined);

  async function handle(request: Request, response: Response, next: Next) {
    const validator = await ready;
    if (followsExpressCase && request.app.enabled('case sensitive routing')) {
      next(new TypeError('Set caseSensitivePaths to match case sensitive routing'));
      return;
    }
    const { originalUrl, method, headers } = request;
    const index = originalUrl.indexOf('?');
    const path = index < 0 ? originalUrl : originalUrl.slice(0, index);
    const query = index < 0 ? '' : originalUrl.slice(index + 1);
    const present =
      Number(headers['content-length']) > 0 || headers['transfer-encoding'] !== undefined;
    // Express 4 parsers can leave {} even when they skipped the media type.
    const body = present && request.readableEnded ? request.body : undefined;
    const plain = request.cookies ?? parseCookies(headers.cookie);
    const cookies = { ...plain, ...request.signedCookies };
    const input = { method, path, query, headers, body, cookies };
    const readBody = async (type: string, charset?: string) => {
      const parse = resolveParser(type, charset, headers['content-encoding']);
      if (request.readableEnded || request.readableDidRead || request.destroyed) {
        throw bodyError(400, 'body_consumed');
      }
      const stream = request.iterator({ destroyOnReturn: false });
      const bytes = await readBytes(stream, limit);
      return parse(bytes);
    };
    const needsReader = present && body === undefined;
    const result = await validator.validateRequest(
      input,
      needsReader ? { context: request, readBody } : { context: request },
    );
    if (result.kind === 'invalid') {
      next(result.error);
      return;
    }
    if (result.kind === 'skipped') {
      next();
      return;
    }
    if (result.kind === 'valid') {
      const { values } = result;
      response.locals.openapi = values;
      if (writeBack) {
        request.body = values.body;
        request.params = { ...request.params, ...values.path };
        Object.defineProperty(request, 'query', {
          value: values.query,
          configurable: true,
          writable: true,
          enumerable: true,
        });
      }
    }
    if (settings.responses) {
      checkJson(response, next, validator, result.operation);
    }
    next();
  }

  function validate(request: Request, response: Response, next: Next) {
    void handle(request, response, next).catch(next);
  }
  return Object.assign(validate, { ready });
}

async function start(
  apiSpec: OpenApiDocument | string,
  settings: ValidatorOptions,
): Promise<Validator> {
  if (typeof apiSpec !== 'string') {
    return compileValidator(apiSpec, settings, compileBearerCookie);
  }
  const { spec, baseUrl, readDocument } = await loadFileSource(apiSpec);
  if (
    !spec ||
    typeof spec !== 'object' ||
    !('openapi' in spec) ||
    typeof spec.openapi !== 'string'
  ) {
    throw new TypeError('Expected an OpenAPI document');
  }
  return compileValidator(
    { ...spec, openapi: spec.openapi },
    { baseUrl, readDocument, ...settings },
    compileBearerCookie,
  );
}

// EOV accepts a non-standard name on HTTP bearer schemes.
function compileBearerCookie(scheme: Readonly<Record<string, unknown>>) {
  const { name } = scheme;
  if (
    scheme.type !== 'http' ||
    typeof scheme.scheme !== 'string' ||
    scheme.scheme.toLowerCase() !== 'bearer' ||
    typeof name !== 'string' ||
    !name
  ) {
    return undefined;
  }
  return function readCookie(request: HttpRequest) {
    const cookies = request.cookies;
    if (!cookies || !Object.hasOwn(cookies, name)) {
      return undefined;
    }
    const token = cookies[name];
    return typeof token === 'string' ? `Bearer ${token}` : '';
  };
}

function checkJson(response: Response, next: Next, validator: Validator, operation: Operation) {
  const json = response.json;
  response.json = function send(body) {
    response.json = json;
    const type = response.getHeader('content-type');
    const headers = typeof type === 'string' ? { 'content-type': type } : {};
    const result = validator.validateResponse(operation, {
      status: response.statusCode,
      headers,
      body,
    });
    for (const name of staleBodyHeaders) {
      response.removeHeader(name);
    }
    if (result.kind === 'invalid') {
      response.removeHeader('content-type');
      response.removeHeader('set-cookie');
      next(result.error);
      return response;
    }
    const contentType = result.headers['content-type'];
    if (typeof contentType === 'string') {
      response.setHeader('content-type', contentType);
    }
    return response.json(result.body);
  };
}
