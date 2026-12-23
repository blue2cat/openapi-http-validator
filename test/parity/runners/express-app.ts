import { deepStrictEqual } from 'node:assert/strict';

import cookieParser from 'cookie-parser';
import type { ErrorRequestHandler, Request, RequestHandler, Response } from 'express';
import type express5 from 'express';
import request from 'supertest';

import type { RequestValues } from '../../../src/index.ts';
import type { Case, CaseRequest, ExpectedIssue } from '../../cases/types.ts';
import {
  loadDocument,
  fixtureUrl,
  isRecord,
  type Outcome,
  prop,
  type Runner,
  type StartupRejection,
  toWire,
} from '../helpers.ts';
import { startupRejection } from './startup.ts';

export interface AdapterInput {
  readonly testCase: Pick<Case, 'spec' | 'options' | 'express' | 'eovDiscriminator'>;
  readonly document?: unknown;
  readonly uploads: { fieldname: string; originalname: string }[];
  readonly onResponseError: (error: unknown, body: unknown, query: unknown) => void;
}

export interface Adapter {
  readonly ready?: Promise<unknown>;
  readonly layers: RequestHandler[];
  issues(error: unknown): readonly ExpectedIssue[];
  observe(
    req: Request,
    res: Response<unknown, { openapi?: RequestValues }>,
  ): { validated: Outcome['validated']; route: string | undefined | Promise<string | undefined> };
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

type CreateAdapter = (input: AdapterInput) => Adapter;

interface Exchange {
  observed?: ReturnType<Adapter['observe']>;
  error?: unknown;
}

export function expressRunner(express: typeof express5, createAdapter: CreateAdapter): Runner {
  return async (c: Case): Promise<Outcome | StartupRejection> => {
    const setup = c.express ?? {};
    const { adapter, gateway, checkSetup } = await prepareAdapters(c, createAdapter);
    let rejection;
    try {
      await adapter.ready;
    } catch (error) {
      rejection = startupRejection(error, c);
    }
    const { app, exchange } = createApp(express, c, adapter, gateway);
    const send = createSender(app, c.request);
    if (c.priorContentType) {
      await send().set('content-type', c.priorContentType).expect(200);
      delete exchange.observed;
      delete exchange.error;
    }
    if (setup.loadFailure) {
      await send().expect(500);
      checkLoadFailure(exchange, rejection);
      delete exchange.error;
    }
    const res = await send();
    if (setup.loadFailure || rejection) {
      checkLoadFailure(exchange, rejection);
    }
    checkSetup();
    if (rejection) {
      deepStrictEqual(res.status, 500);
      return rejection;
    }

    const { error: middlewareError, observed } = exchange;
    const headers: unknown = res.headers;
    const body: unknown = res.type?.startsWith('text/') ? res.text : res.body;
    const issues =
      middlewareError === undefined || setup.loadFailure ? [] : adapter.issues(middlewareError);
    return {
      status: res.status,
      issues,
      validated: observed?.validated,
      route: await observed?.route,
      headers: responseHeaders(headers),
      body,
    };
  };
}

async function prepareAdapters(
  c: Case,
  createAdapter: CreateAdapter,
): Promise<{
  adapter: Adapter;
  gateway: Adapter | undefined;
  checkSetup: () => void;
}> {
  let callback: { error: unknown; body: unknown; query: unknown } | undefined;
  const setup = c.express ?? {};
  const url = fixtureUrl(c.spec);
  const document = setup.objectSpec ? await loadDocument(url) : undefined;
  const before = structuredClone(document);
  const uploads: AdapterInput['uploads'] = [];
  const input: AdapterInput = {
    testCase: c,
    document,
    uploads,
    onResponseError(error, body, query) {
      callback = { error, body, query };
      if (setup.onResponseError === 'throw') {
        throw error;
      }
    },
  };
  const adapter = createAdapter(input);
  const gateway = setup.gateway
    ? createAdapter({ ...input, testCase: setup.gateway, document: undefined })
    : undefined;

  function checkSetup(): void {
    if (setup.objectSpec) {
      deepStrictEqual(document, before);
    }
    if (setup.uploadedFile) {
      deepStrictEqual(uploads, [setup.uploadedFile]);
    }

    if (setup.onResponseError) {
      deepStrictEqual(callback !== undefined, setup.onResponseError !== 'unexpected');
    }
    if (setup.callbackIssue) {
      const issues = adapter.issues(callback?.error);
      deepStrictEqual(issues, [setup.callbackIssue]);
      deepStrictEqual(callback?.body, c.respond?.body);
      const query = isRecord(callback?.query) ? { ...callback.query } : {};
      deepStrictEqual(query, c.expect.validated?.query);
    }
  }
  return { adapter, gateway, checkSetup };
}

function createApp(
  express: typeof express5,
  testCase: Case,
  adapter: Adapter,
  gateway: Adapter | undefined,
): { app: express5.Express; exchange: Exchange } {
  const exchange: Exchange = {};
  const app = express();
  const setup = testCase.express ?? {};

  if (!setup.noParsers) {
    installParsers(app, express);
  }
  if (setup.gateway && gateway) {
    const { urlPrefix } = setup.gateway;

    const rewrite: RequestHandler = (req, _res, next) => {
      // oxlint-disable-next-line no-param-reassign -- rewriting the URL is what a gateway does
      req.url = `${urlPrefix}${req.originalUrl}`;
      next();
    };

    app.use(gateway.layers, rewrite);
  }
  const handler: RequestHandler = (req, res, next) => {
    const { validated, route } = adapter.observe(req, res);
    exchange.observed = { validated: structuredClone(validated), route };
    if (setup.fallThrough) {
      next();
      return;
    }
    respond(res, testCase.respond);
  };
  // Like Express's default error handler, which sends `err.headers`.
  const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
    exchange.error = err;
    const status = prop(err, 'status');
    const headers = prop(err, 'headers');
    res.status(typeof status === 'number' ? status : 500);
    if (isRecord(headers)) {
      res.set(headers);
    }
    res.end();
  };

  const layers = [...adapter.layers, nest(express, setup.handlerAt ?? [], handler)];
  if (setup.mount === undefined) {
    app.use(layers);
  } else {
    app.use(setup.mount, express.Router().use(layers));
  }
  app.use(errorHandler);
  return { app, exchange };
}

function responseHeaders(headers: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (isRecord(headers)) {
    for (const [name, value] of Object.entries(headers)) {
      result[name] = String(value);
    }
  }
  return result;
}

function checkLoadFailure({ error, observed }: Exchange, rejection?: StartupRejection): void {
  if (rejection && prop(error, 'code') !== rejection.startupError) {
    throw error;
  }
  if (!(error instanceof Error) || observed) {
    throw new Error('Expected a spec load error');
  }
}

function installParsers(app: express5.Express, express: typeof express5): void {
  app.use(express.json());
  app.use(express.json({ type: 'application/*+json' }));
  app.use(express.json({ type: 'application/*+json*' }));
  app.use(express.text());
  app.use(express.text({ type: 'text/html' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(cookieParser());
}

function respond(res: Response, response: Case['respond'] = {}): void {
  res.status(response.status ?? 200).set(response.headers ?? {});
  const { body } = response;
  if (response.jsonEmpty) {
    res.json();
  } else if (body === undefined) {
    res.end();
  } else if (typeof body === 'string' && response.headers?.['content-type']?.startsWith('text/')) {
    res.send(body);
  } else {
    res.json(structuredClone(body));
  }
}

function createSender(app: express5.Express, input: CaseRequest): () => request.Test {
  const wire = toWire(input);
  return () => {
    const test = request(app)[methods[wire.method]](wire.url).set(wire.headers);
    for (const [key, value] of input.fields ?? []) {
      test.field(key, value);
    }
    for (const [key, name] of input.files ?? []) {
      test.attach(key, Buffer.from('{}'), name);
    }
    return wire.body === undefined ? test : test.send(wire.body);
  };
}

function nest(
  express: typeof express5,
  at: readonly string[],
  handler: RequestHandler,
): RequestHandler {
  const [first, ...rest] = at;
  if (first === undefined) {
    return handler;
  }
  if (rest.length === 0) {
    return express.Router().all(first, handler);
  }
  return express.Router().use(first, nest(express, rest, handler));
}
