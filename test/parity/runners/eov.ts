import { deepStrictEqual } from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import cookieParser from 'cookie-parser';
import type { ErrorRequestHandler, Request, RequestHandler } from 'express';
import type express5 from 'express';
import { middleware, resolvers } from 'express-openapi-validator';
import request from 'supertest';

import type { RequestOptions, ResponseOptions, ValidatorOptions } from '../../../src/index.ts';
import type { Case, CaseRequest } from '../../cases/types.ts';
import {
  loadDocument,
  fixtureUrl,
  isRecord,
  type Outcome,
  prop,
  type Runner,
  toWire,
} from '../helpers.ts';
import { translateEovError } from './eov-errors.ts';

type EovOptions = Parameters<typeof middleware>[0];

interface EovRequest extends Request {
  openapi?: { openApiRoute: string; pathParams: Record<string, unknown> };
}

const methods = {
  GET: 'get',
  POST: 'post',
  PUT: 'put',
  PATCH: 'patch',
  DELETE: 'delete',
  HEAD: 'head',
  OPTIONS: 'options',
} as const satisfies Record<CaseRequest['method'], string>;

/** Runs cases on EOV, in an app like the one EOV's own tests build. */
export function eovRunner(express: typeof express5): Runner {
  return async (c: Case): Promise<Outcome> => {
    let validated: Outcome['validated'];
    let route: Outcome['route'];
    let error: unknown;
    let schemeUsed: object | undefined;
    let callbackError: unknown;
    let callbackBody: unknown;
    let callbackQuery: unknown;
    const setup = c.express ?? {};

    const app = express();
    // The body parsers from EOV's test/common/app.ts.
    if (!setup.noParsers) {
      app.use(express.json());
      app.use(express.json({ type: 'application/*+json' }));
      app.use(express.json({ type: 'application/*+json*' }));
      app.use(express.text());
      app.use(express.text({ type: 'text/html' }));
      app.use(express.urlencoded({ extended: false }));
      app.use(cookieParser());
    }
    if (setup.gateway) {
      const { spec, options, urlPrefix } = setup.gateway;
      const rewrite: RequestHandler = (req, _res, next) => {
        // oxlint-disable-next-line no-param-reassign -- rewriting the URL is what a gateway does
        req.url = `${urlPrefix}${req.originalUrl}`;
        next();
      };
      app.use(
        middleware({ apiSpec: fileURLToPath(fixtureUrl(spec)), ...toEovOptions(options) }),
        rewrite,
      );
    }

    // One handler for every path, so no Express route syntax is involved. EOV
    // fills `req.params` only on routes that declare them, so read `req.openapi`.
    const handler: RequestHandler = (req, res, next) => {
      const { openapi } = req as EovRequest;
      const cookies: unknown = req.cookies;
      const body: unknown = req.body;
      route = openapi?.openApiRoute;
      validated = structuredClone({
        path: openapi?.pathParams ?? {},
        query: req.query,
        headers: req.headers,
        cookies: isRecord(cookies) ? cookies : {},
        body,
      });
      if (setup.fallThrough) {
        next();
        return;
      }
      const respond = c.respond ?? {};
      res.status(respond.status ?? 200).set(respond.headers ?? {});
      if (respond.jsonEmpty) res.json();
      else if (respond.body === undefined) res.end();
      else if (
        typeof respond.body === 'string' &&
        respond.headers?.['content-type']?.startsWith('text/')
      )
        res.send(respond.body);
      else res.json(structuredClone(respond.body));
    };
    // Like Express's default error handler, which sends `err.headers`.
    const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
      error = err;
      const status = prop(err, 'status');
      const headers = prop(err, 'headers');
      res.status(typeof status === 'number' ? status : 500);
      if (isRecord(headers)) res.set(headers);
      res.end();
    };
    const document = setup.objectSpec ? await loadDocument(fixtureUrl(c.spec)) : undefined;
    const before = structuredClone(document);
    const uploads: { fieldname: string; originalname: string }[] = [];
    const layers = [
      ...middleware({
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fixture is checked by EOV at startup
        apiSpec: (document ?? fileURLToPath(fixtureUrl(c.spec))) as EovOptions['apiSpec'],
        ...(setup.uploadedFile && {
          fileUploader: {
            fileFilter(_req, { fieldname, originalname }, done) {
              uploads.push({ fieldname, originalname });
              done(null, true);
            },
          },
        }),
        ...toEovOptions(c.options, c.eovDiscriminator, (scheme) => {
          schemeUsed = scheme;
        }),
        ...(setup.useRequestUrl !== undefined && { useRequestUrl: setup.useRequestUrl }),
        ...(setup.fileUploader === false && { fileUploader: false }),
        ...(setup.operationHandlers && {
          operationHandlers:
            setup.operationHandlers === 'module'
              ? {
                  basePath: fileURLToPath(fixtureUrl('operations/routes')),
                  resolver: resolvers.modulePathResolver,
                }
              : fileURLToPath(fixtureUrl('operations')),
        }),
        ...(setup.onResponseError && {
          validateResponses: {
            onError(err, body, req) {
              callbackBody = body;
              callbackQuery = req.query;
              callbackError = err;
              if (setup.onResponseError === 'throw') throw err;
            },
          },
        }),
      }),
      nest(express, setup.handlerAt ?? [], handler),
    ];
    if (setup.mount === undefined) app.use(layers);
    else app.use(setup.mount, express.Router().use(layers));
    app.use(errorHandler);

    const wire = toWire(c.request);
    const send = () => {
      const test = request(app)[methods[wire.method]](wire.url).set(wire.headers);
      for (const [key, value] of c.request.fields ?? []) test.field(key, value);
      for (const [key, name] of c.request.files ?? []) test.attach(key, Buffer.from('{}'), name);
      return wire.body === undefined ? test : test.send(wire.body);
    };
    if (c.priorContentType) {
      await send().set('content-type', c.priorContentType).expect(200);
      validated = undefined;
      route = undefined;
    }
    if (setup.loadFailure) {
      await send().expect(500);
      if (!(error instanceof Error) || validated) throw new Error('Expected a spec load error');
      error = undefined;
    }
    const res = await send();
    if (
      setup.onResponseError &&
      Boolean(callbackError) !== (setup.onResponseError !== 'unexpected')
    )
      throw new Error('Expected response error callback');
    if (setup.objectSpec) deepStrictEqual(document, before);
    if (setup.uploadedFile) deepStrictEqual(uploads, [setup.uploadedFile]);
    if (setup.callbackIssue) {
      deepStrictEqual(translateEovError(callbackError), [setup.callbackIssue]);
      deepStrictEqual(callbackBody, c.respond?.body);
      deepStrictEqual(
        { ...(isRecord(callbackQuery) ? callbackQuery : {}) },
        c.expect.validated?.query,
      );
    }
    if (setup.loadFailure && (!(error instanceof Error) || validated))
      throw new Error('Expected a spec load error');
    const headers: unknown = res.headers;
    const body: unknown = res.type?.startsWith('text/') ? res.text : res.body;

    return {
      status: res.status,
      issues: error === undefined || setup.loadFailure ? [] : translateEovError(error, schemeUsed),
      validated,
      route,
      headers: isRecord(headers)
        ? Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, String(v)]))
        : {},
      body,
    };
  };
}

function nest(
  express: typeof express5,
  at: readonly string[],
  handler: RequestHandler,
): RequestHandler {
  const [first, ...rest] = at;
  if (first === undefined) return handler;
  if (rest.length === 0) return express.Router().all(first, handler);
  return express.Router().use(first, nest(express, rest, handler));
}

// Unmapped options throw rather than being dropped. Build fresh objects: EOV
// writes defaults into its options, and the core runner deep-froze the case's.
function toEovOptions(
  options: ValidatorOptions = {},
  discriminator?: boolean,
  onScheme?: (scheme: object) => void,
): Omit<EovOptions, 'apiSpec'> {
  const {
    validateSpec,
    formats,
    validateFormats,
    requests,
    responses,
    security,
    serDes,
    ignorePaths,
    ignoreUndocumented,
    wildcardPaths,
    ...rest
  } = options;
  const unmapped = Object.keys(rest);
  if (unmapped.length > 0) notMapped(unmapped.join(', '));
  if (wildcardPaths === false) throw new Error('EOV always matches wildcard paths');
  const result: Omit<EovOptions, 'apiSpec'> = {};
  if (validateSpec !== undefined) result.validateApiSpec = validateSpec;
  if (typeof validateFormats === 'string') {
    result.validateFormats = true;
    result.ajvFormats = { mode: validateFormats };
  } else if (validateFormats !== undefined) {
    result.validateFormats = validateFormats;
  }
  if (serDes) result.serDes = serDes.map((entry) => Object.assign({}, entry));
  if (formats) result.formats = { ...formats };
  if (requests !== undefined) {
    result.validateRequests =
      typeof requests === 'object' ? toEovRequestOptions(requests, discriminator) : requests;
  }
  if (responses !== undefined) {
    result.validateResponses =
      typeof responses === 'object' ? toEovResponseOptions(responses) : responses;
  }
  if (typeof security === 'object') {
    const handlers: Record<
      string,
      (req: Request, scopes: string[], scheme: object) => boolean | Promise<boolean>
    > = {};
    for (const [name, handler] of Object.entries(security.handlers ?? {})) {
      handlers[name] = (req, scopes, scheme) => {
        onScheme?.(scheme);
        const query = new URL(req.originalUrl, 'http://localhost').search.slice(1);
        return handler({
          name,
          scopes,
          scheme: { ...scheme },
          context: req,
          request: {
            method: req.method,
            path: req.path,
            ...(query && { query }),
            headers: req.headers,
          },
        });
      };
    }
    result.validateSecurity = { handlers };
  } else if (security !== undefined) result.validateSecurity = security;
  if (ignorePaths !== undefined) result.ignorePaths = ignorePaths;
  if (ignoreUndocumented !== undefined) result.ignoreUndocumented = ignoreUndocumented;
  return result;
}

function toEovRequestOptions(
  options: RequestOptions,
  discriminator?: boolean,
): NonNullable<EovOptions['validateRequests']> {
  const { coerceBody, ...rest } = options;
  return {
    ...rest,
    ...(discriminator !== undefined && { discriminator }),
    ...(coerceBody !== undefined && { coerceTypes: coerceBody }),
  };
}

function toEovResponseOptions(
  options: ResponseOptions,
): NonNullable<EovOptions['validateResponses']> {
  const { coerceBody, ...rest } = options;
  return {
    ...rest,
    ...(coerceBody !== undefined && { coerceTypes: coerceBody }),
  };
}

function notMapped(names: string): never {
  throw new Error(`The EOV runner can't map ${names} yet`);
}
