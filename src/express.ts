import { loadExpressDocuments } from './adapters/express/documents.ts';
import { loadFileSource } from './adapters/express/files.ts';
import {
  interceptResponse,
  cancelResponse,
  type ExpressResponse,
} from './adapters/express/response.ts';
import { bodyError, resolveParser, readBytes, resolveLimit } from './adapters/shared/body.ts';
import type { ValidationError } from './core/errors.ts';
/* oxlint-disable no-param-reassign -- Express exposes validated values and response hooks through mutable middleware arguments. */
import { parseCookies } from './core/http/cookies.ts';
import type {
  HeaderValues,
  HttpRequest,
  OpenApiDocument,
  Operation,
  ValidatorOptions,
  Validator,
  ResponseOptions,
  RequestValues,
} from './core/types.ts';
import { compileExchange, type Exchange } from './core/validator.ts';

export interface ExpressOptions extends ValidatorOptions {
  readonly validateResponses?:
    | boolean
    | (ResponseOptions & {
        /** Observe a validation failure and allow the original response through. */
        readonly onError?: OnError;
      });
  readonly apiSpec: OpenApiDocument | string;
  /** Resolve each documented operation once, before ready fulfills. */
  readonly resolveHandler?: (
    operation: Operation,
  ) => Handler | undefined | Promise<Handler | undefined>;
  /** Match the current Express URL after mounting or rewriting. Defaults to false. */
  readonly useRequestUrl?: boolean;
  readonly writeBack?: boolean;
  readonly maxRequestBodyBytes?: number;
}

type OnError = (error: ValidationError, body: unknown, request: Request) => void;

interface Request {
  app: { enabled(setting: string): boolean };
  originalUrl: string;
  url: string;
  method: string;
  headers: HeaderValues;
  cookies?: Record<string, string>;
  signedCookies?: Record<string, string>;
  body?: unknown;
  params: Record<string, unknown>;
  query: unknown;
  readableEnded: boolean;
  readableDidRead?: boolean;
  destroyed?: boolean;
  iterator(options: { destroyOnReturn: boolean }): AsyncIterable<Uint8Array>;
}
type Next = (error?: unknown) => void;
// Express 4 and 5 handlers can declare more specific request and response types.
type Handler = {
  handle(request: Request, response: ExpressResponse, next: Next): unknown;
}['handle'];

export interface Middleware {
  (request: Request, response: ExpressResponse, next: Next): void;
  readonly ready: Promise<Validator>;
}

/** Starts compilation immediately. Await ready before listening to surface startup errors. */
export function middleware(options: ExpressOptions): Middleware {
  const {
    apiSpec,
    useRequestUrl = false,
    writeBack = false,
    maxRequestBodyBytes,
    resolveHandler,
    ...rest
  } = options;
  if (typeof useRequestUrl !== 'boolean') {
    throw new TypeError('Invalid useRequestUrl');
  }

  if (typeof writeBack !== 'boolean') {
    throw new TypeError('Invalid writeBack');
  }

  if (resolveHandler !== undefined && typeof resolveHandler !== 'function') {
    throw new TypeError('Invalid resolveHandler');
  }

  // Express routes case-insensitively by default. Matching paths any other way
  // would let a request skip validation and still reach a documented handler.
  const followsExpressCase = options.caseSensitivePaths === undefined;
  const settings = followsExpressCase ? { ...rest, caseSensitivePaths: false } : rest;
  const limit = resolveLimit(maxRequestBodyBytes);
  const { validateResponses } = settings;
  const onError = resolveOnError(validateResponses);
  // The core rejects options it doesn't know, and onError is Express-only.
  if (
    validateResponses &&
    typeof validateResponses === 'object' &&
    'onError' in validateResponses
  ) {
    const { onError: _onError, ...core } = validateResponses;
    settings.validateResponses = core;
  }

  const handlers = new Map<Operation, Handler>();
  const ready = start(apiSpec, settings).then(async ({ validator, operations }) => {
    if (resolveHandler !== undefined) {
      const pending = operations.map((operation) =>
        resolveOperationHandler(operation, resolveHandler),
      );
      for (const [operation, handler] of await Promise.all(pending)) {
        handlers.set(operation, handler);
      }
    }

    return validator;
  });
  // A request can arrive long after startup rejected.
  void ready.catch(() => undefined);

  async function handle(request: Request, response: ExpressResponse, next: Next) {
    const validator = await ready;
    if (followsExpressCase && request.app.enabled('case sensitive routing')) {
      next(new TypeError('Set caseSensitivePaths to match case sensitive routing'));
      return;
    }

    const url = useRequestUrl ? request.url : request.originalUrl;
    const input = toHttpRequest(request, url);
    const requestOptions = hasUnreadBody(request, input)
      ? { context: request, readBody: createBodyReader(request, limit) }
      : { context: request };
    const result = await validator.validateRequest(input, requestOptions);
    if (result.kind === 'invalid') {
      next(result.error);
      return;
    }

    if (result.kind === 'skipped') {
      next();
      return;
    }

    if (result.kind === 'valid') {
      response.locals.openapi = result.values;
      if (writeBack) {
        writeValuesBack(request, result.values);
      }
    }

    if (settings.validateResponses) {
      const { operation } = result;
      interceptResponse(response, {
        head: operation.method === 'HEAD',
        validate: (output) => validator.validateResponse(operation, output),
        report: onError ? (error, output) => onError(error, output, request) : undefined,
        next,
      });
    }

    const handler = handlers.get(result.operation);
    if (handler === undefined) {
      next();
      return;
    }

    await handler(request, response, next);
  }

  function validate(request: Request, response: ExpressResponse, next: Next) {
    function proceed(error?: unknown) {
      if (isExpressError(error)) {
        cancelResponse(response);
      }
      next(error);
    }
    void handle(request, response, proceed).catch((cause: unknown) => {
      const error = isExpressError(cause)
        ? cause
        : new Error('Express middleware failed', { cause });
      proceed(error);
    });
  }
  return Object.assign(validate, { ready });
}

// Express treats falsy values and routing signals as control flow in next().
// A thrown value or rejected promise must always take the error path.
function isExpressError(value: unknown): boolean {
  return Boolean(value) && value !== 'route' && value !== 'router';
}

async function resolveOperationHandler(
  operation: Operation,
  resolveHandler: NonNullable<ExpressOptions['resolveHandler']>,
): Promise<readonly [Operation, Handler]> {
  const handler = await resolveHandler(operation);
  if (typeof handler !== 'function') {
    throw new TypeError(`Missing handler for ${operation.method} ${operation.path}`);
  }

  return [operation, handler];
}

function toHttpRequest(request: Request, url: string): HttpRequest {
  const { method, headers } = request;
  const { path, query } = splitUrl(url);
  // Express 4 parsers can leave {} even when they skipped the media type.
  const body = hasBody(headers) && request.readableEnded ? request.body : undefined;
  const parsedCookies = request.cookies ?? parseCookies(headers.cookie);
  const cookies = { ...parsedCookies, ...request.signedCookies };
  return { method, path, query, headers, body, cookies };
}

function splitUrl(url: string): { path: string; query: string } {
  const index = url.indexOf('?');
  if (index < 0) {
    return { path: url, query: '' };
  }

  return { path: url.slice(0, index), query: url.slice(index + 1) };
}

function hasBody(headers: HeaderValues): boolean {
  const hasLength = Number(headers['content-length']) > 0;
  const hasTransferEncoding = headers['transfer-encoding'] !== undefined;
  return hasLength || hasTransferEncoding;
}

function hasUnreadBody(request: Request, input: HttpRequest): boolean {
  return hasBody(request.headers) && input.body === undefined;
}

function createBodyReader(request: Request, limit: number) {
  return async function readBody(type: string, charset?: string) {
    const parse = resolveParser(type, charset, request.headers['content-encoding']);
    if (request.readableEnded || request.readableDidRead || request.destroyed) {
      throw bodyError(400, 'body_consumed');
    }

    const stream = request.iterator({ destroyOnReturn: false });
    const bytes = await readBytes(stream, limit);
    return parse(bytes);
  };
}

function writeValuesBack(request: Request, values: RequestValues): void {
  request.body = values.body;
  request.params = { ...request.params, ...values.path };
  // Express 5 defines `query` as a getter, so assigning to it would throw.
  Object.defineProperty(request, 'query', {
    value: values.query,
    configurable: true,
    writable: true,
    enumerable: true,
  });
}

function resolveOnError(
  validateResponses: ExpressOptions['validateResponses'],
): OnError | undefined {
  const onError =
    typeof validateResponses === 'object' && validateResponses !== null
      ? validateResponses.onError
      : undefined;
  if (onError === undefined) {
    return undefined;
  }

  // An async function reports `[object AsyncFunction]`.
  const isSynchronous =
    typeof onError === 'function' &&
    Object.prototype.toString.call(onError) === '[object Function]';
  if (!isSynchronous) {
    throw new TypeError('Expected a synchronous validateResponses.onError callback');
  }

  return onError;
}

async function start(
  apiSpec: OpenApiDocument | string,
  settings: ValidatorOptions,
): Promise<Exchange> {
  const adapter = { compileFallback: compileBearerCookie, loadDocuments: loadExpressDocuments };
  if (typeof apiSpec !== 'string') {
    return compileExchange(apiSpec, settings, adapter);
  }

  const { spec, documentUrl, readDocument } = await loadFileSource(apiSpec);
  if (
    !spec ||
    typeof spec !== 'object' ||
    !('openapi' in spec) ||
    typeof spec.openapi !== 'string'
  ) {
    throw new TypeError('Expected an OpenAPI document');
  }

  return compileExchange(
    { ...spec, openapi: spec.openapi },
    { documentUrl, readDocument, ...settings },
    adapter,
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
    const { cookies } = request;
    if (!cookies || !Object.hasOwn(cookies, name)) {
      return undefined;
    }

    const token = cookies[name];
    return typeof token === 'string' ? `Bearer ${token}` : '';
  };
}
