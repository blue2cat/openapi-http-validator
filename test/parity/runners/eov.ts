import { fileURLToPath } from 'node:url';

import cookieParser from 'cookie-parser';
import type { ErrorRequestHandler, Request, RequestHandler } from 'express';
import type express5 from 'express';
import { middleware } from 'express-openapi-validator';
import request from 'supertest';

import type { RequestOptions, ResponseOptions, ValidatorOptions } from '../../../src/index.ts';
import type { Case, CaseRequest } from '../../cases/types.ts';
import { fixtureUrl, isRecord, type Outcome, prop, type Runner, toWire } from '../helpers.ts';
import { translateEovError } from './eov-errors.ts';

type EovOptions = Parameters<typeof middleware>[0];

interface EovRequest extends Request {
  openapi?: { pathParams: Record<string, unknown> };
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
    let error: unknown;

    const app = express();
    // The body parsers from EOV's test/common/app.ts.
    app.use(express.json());
    app.use(express.json({ type: 'application/*+json' }));
    app.use(express.json({ type: 'application/*+json*' }));
    app.use(express.text());
    app.use(express.text({ type: 'text/html' }));
    app.use(express.urlencoded({ extended: false }));
    app.use(cookieParser());
    app.use(middleware({ apiSpec: fileURLToPath(fixtureUrl(c.spec)), ...toEovOptions(c.options) }));

    // One handler for every path, so no Express route syntax gets involved.
    // EOV converts the path parameters in `req.openapi`, and copies them into
    // `req.params` only for routes that declare them.
    const handler: RequestHandler = (req, res) => {
      const cookies: unknown = req.cookies;
      const body: unknown = req.body;
      validated = structuredClone({
        path: (req as EovRequest).openapi?.pathParams ?? {},
        query: req.query,
        headers: req.headers,
        cookies: isRecord(cookies) ? cookies : {},
        body,
      });
      const respond = c.respond ?? {};
      res.status(respond.status ?? 200).set(respond.headers ?? {});
      if (respond.body === undefined) res.end();
      else res.json(respond.body);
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
    app.use(handler, errorHandler);

    const wire = toWire(c.request);
    let test = request(app)[methods[wire.method]](wire.url).set(wire.headers);
    if (wire.body !== undefined) test = test.send(wire.body);
    const res = await test;
    const headers: unknown = res.headers;
    const body: unknown = res.body;

    return {
      status: res.status,
      issues: error === undefined ? [] : translateEovError(error),
      validated,
      headers: isRecord(headers)
        ? Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, String(v)]))
        : {},
      body,
    };
  };
}

// Maps this project's option names to EOV's. Each port adds the options its
// cases use; anything not mapped yet fails loudly instead of being dropped.
// Build fresh objects: EOV writes defaults into the options it gets, and the
// core runner has deep-frozen the case's.
function toEovOptions(options: ValidatorOptions = {}): Omit<EovOptions, 'apiSpec'> {
  const { validateSpec, requests, responses, security, ignorePaths, ignoreUndocumented, ...rest } =
    options;
  const unmapped = Object.keys(rest);
  if (unmapped.length > 0) notMapped(unmapped.join(', '));
  return {
    validateApiSpec: validateSpec,
    validateRequests: typeof requests === 'object' ? toEovRequestOptions(requests) : requests,
    validateResponses: typeof responses === 'object' ? toEovResponseOptions(responses) : responses,
    validateSecurity: typeof security === 'object' ? notMapped('security.handlers') : security,
    ignorePaths,
    ignoreUndocumented,
  };
}

function toEovRequestOptions(o: RequestOptions): EovOptions['validateRequests'] {
  return {
    allowUnknownQueryParameters: o.allowUnknownQueryParameters,
    coerceTypes: o.coerceBody,
    removeAdditional: o.removeAdditional,
    allErrors: o.allErrors,
  };
}

function toEovResponseOptions(o: ResponseOptions): EovOptions['validateResponses'] {
  return {
    coerceTypes: o.coerceBody,
    removeAdditional: o.removeAdditional,
    allErrors: o.allErrors,
  };
}

function notMapped(names: string): never {
  throw new Error(`The EOV runner can't map ${names} yet`);
}
