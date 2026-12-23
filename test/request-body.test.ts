import express from 'express';
import express4 from 'express4';
import { Hono } from 'hono';
import request from 'supertest';
import { expect, it, vi } from 'vitest';

import { middleware } from '../src/express.ts';
import { createMiddleware as createFetch } from '../src/fetch.ts';
import { createMiddleware as createHono, type Variables } from '../src/hono.ts';
import { createValidator, type ValidationError } from '../src/index.ts';

function document(content: Record<string, unknown>, required = true) {
  const post = { requestBody: { required, content }, responses: { 200: { description: 'OK' } } };
  return {
    openapi: '3.1.0',
    info: { title: 'Bodies', version: '1' },
    paths: { '/': { post } },
  };
}

const spec = document({
  '*/*': { schema: { const: 'any' } },
  'application/*': { schema: { const: 'family' } },
  'application/json': { schema: { const: 'exact' } },
  'application/json; version=2': { schema: { const: 'version' } },
  'application/json; version=2; profile="A;B"': { schema: { const: 'profile' } },
});
const validator = await createValidator(spec);
const input = { method: 'POST', path: '/' };

it.each([
  ['text/plain', 'any'],
  ['application/ld+json', 'family'],
  ['Application/JSON; version=1', 'exact'],
  ['application/json;VERSION="2";charset=utf-8', 'version'],
  ['application/json; profile="A;B"; version=2', 'profile'],
  ['application/json; profile="a;b"; version=2', 'version'],
  [String.raw`application/json; profile="A\;B"; version=2`, 'profile'],
  [String.raw`application/json; note="a\";b"; version=2`, 'version'],
  ['application/json; note=""; version=2', 'version'],
])('selects the most specific schema for %s', async (type, body) => {
  const headers = { 'Content-Type': type };
  const valid = await validator.validateRequest({ ...input, headers, body });
  const invalid = await validator.validateRequest({ ...input, headers, body: 'other' });

  expect(valid).toMatchObject({ kind: 'valid', values: { body } });
  expect(invalid).toMatchObject({
    error: { status: 400, issues: [{ in: 'body', path: '', code: 'const' }] },
  });
});

it.for([
  undefined,
  '*/*',
  'application/*',
  'text/plain; a="',
  'text/plain; a="valid"junk; b=2',
  'text/plain; a=1; A=2',
  'text/plain, text/html',
  ['text/plain', 'text/html'],
])('rejects a missing or invalid type before reading (%j)', async (type) => {
  const readBody = vi.fn<() => Promise<unknown>>();
  const headers = { 'content-type': type };

  const result = await validator.validateRequest({ ...input, headers }, { readBody });

  expect(readBody).not.toHaveBeenCalled();
  expect(result).toMatchObject({
    error: {
      status: 415,
      issues: [{ in: 'header', path: '/content-type', code: 'unsupported_media_type' }],
    },
  });
});

const form = 'application/x-www-form-urlencoded';
const apiSpec = document({
  'application/*': {},
  'text/*': { schema: { type: 'string' } },
  [form]: { schema: { type: 'object', required: ['name'] } },
});
const formData = 'name=A+B&tag=x%26y&tag=&tag=x%26y&__proto__=ok';
const fields = { name: 'A B', tag: ['x&y', '', 'x&y'], ['__proto__']: 'ok' };

const optional = await createValidator(document({ 'application/json': {} }, false));

it('checks a supplied media type even when an optional body is absent', async () => {
  const absent = await optional.validateRequest(input);
  const wrong = await optional.validateRequest({
    ...input,
    headers: { 'content-type': 'text/plain' },
  });

  expect(absent).toMatchObject({ kind: 'valid', values: { body: undefined } });
  expect(wrong).toMatchObject({
    error: {
      status: 415,
      issues: [{ in: 'header', path: '/content-type', code: 'unsupported_media_type' }],
    },
  });
});

it.for([null, false, 0, ''])('preserves a parsed falsy body (%j)', async (body) => {
  const headers = { 'content-type': 'application/json' };
  const result = await optional.validateRequest({ ...input, headers, body });
  expect(result).toMatchObject({ kind: 'valid', values: { body } });
});

function fail(
  error: ValidationError,
  _req: unknown,
  res: express.Response | express4.Response,
  _next: unknown,
) {
  res.status(error.status).json(error.issues);
}

function send(req: express.Request | express4.Request, res: express.Response | express4.Response) {
  res.json(req.body);
}

const validate = middleware({ apiSpec, maxRequestBodyBytes: formData.length, writeBack: true });
const app4 = express4();
app4.use(validate);
app4.post('/', send);
app4.use(fail);
const app5 = express();
app5.use(validate);
app5.post('/', send);
app5.use(fail);

for (const [version, app] of [
  ['4', app4],
  ['5', app5],
] as const) {
  it(`reads and limits unparsed Express ${version} streams`, async () => {
    await request(app).post('/').type(form).send(formData).expect(200, fields);
    await request(app).post('/').type('text/html').send('hello').expect(200, '"hello"');
    await request(app)
      .post('/')
      .type('application/problem+json')
      .send('false')
      .expect(200, 'false');
    const large = await request(app)
      .post('/?bad=1')
      .type('json')
      .send(formData + '!')
      .expect(413);
    expect(large.body).toMatchObject([{ in: 'body', path: '', code: 'body_too_large' }]);
  });
}

it('rejects a drained Express stream without a parsed value', async () => {
  const app = express();
  app.use((req, _res, next) => {
    req.on('end', next);
    req.resume();
  });
  app.use(middleware({ apiSpec }));
  app.use(fail);

  const result = await request(app).post('/').type('text/plain').send('hello').expect(400);
  expect(result.body).toMatchObject([{ in: 'body', path: '', code: 'body_consumed' }]);
});

const fetchBody = await createFetch(apiSpec, { maxRequestBodyBytes: 3 });
it.each([
  ['application/octet-stream', 'abcd', 415, 'header', '/content-type', 'unsupported_media_type'],
  ['text/plain;charset=latin1', 'abcd', 415, 'header', '/content-type', 'unsupported_media_type'],
  ['text/plain', 'éé', 413, 'body', '', 'body_too_large'],
  ['application/json', '{', 400, 'body', '', 'malformed_json'],
  ['text/plain', new Uint8Array([255]), 400, 'body', '', 'malformed_utf8'],
] as const)(
  'reports %s input errors before query errors for %j',
  async (type, body, status, location, path, code) => {
    const headers = { 'content-type': type };
    const raw = new Request('http://localhost/?bad=1', { method: 'POST', headers, body });
    const handler = vi.fn<() => Response>(() => new Response());

    const result = await fetchBody(raw, handler);

    expect(result.status).toBe(status);
    expect(await result.json()).toEqual({ issues: [{ in: location, path, code }] });
    expect(raw.bodyUsed).toBe(status !== 415);
    expect(handler).not.toHaveBeenCalled();
  },
);

it('rejects compressed input before reading bytes', async () => {
  const headers = { 'content-type': 'text/plain', 'content-encoding': 'gzip' };
  const raw = new Request('http://localhost/', { method: 'POST', headers, body: 'abcd' });

  const result = await fetchBody(raw, () => new Response());

  expect(result.status).toBe(415);
  expect(await result.json()).toEqual({
    issues: [{ in: 'header', path: '/content-encoding', code: 'unsupported_content_encoding' }],
  });
  expect(raw.bodyUsed).toBe(false);
});

it('keeps the original Hono form available after validation', async () => {
  const app = new Hono<{ Variables: Variables }>();
  app.use(await createHono(apiSpec));
  app.post('/', async (context) => {
    const raw = await context.req.text();
    return context.json({ raw, body: context.get('openapi')?.body });
  });

  const headers = { 'content-type': form };
  const result = await app.request('/', { method: 'POST', headers, body: formData });

  expect(await result.json()).toEqual({ raw: formData, body: fields });
});

it('treats an empty stream as an absent required body', async () => {
  const raw = new Request('http://localhost/', { method: 'POST', body: '' });

  const result = await fetchBody(raw, () => new Response());

  expect(result.status).toBe(400);
  expect(await result.json()).toEqual({ issues: [{ in: 'body', path: '', code: 'required' }] });
});

it('counts cached Hono bytes before decoding them', async () => {
  const app = new Hono<{ Variables: Variables }>();
  app.use(async (context, next) => {
    await context.req.arrayBuffer();
    await next();
  });
  app.use(await createHono(apiSpec, { maxRequestBodyBytes: 1 }));
  app.post('/', (context) => context.text('ok'));

  const headers = { 'content-type': 'text/plain' };
  const body = new Uint8Array([255, 255]);
  const response = await app.request('/', { method: 'POST', headers, body });

  expect(response.status).toBe(413);
  expect(await response.json()).toEqual({
    issues: [{ in: 'body', path: '', code: 'body_too_large' }],
  });
});

it('reports schema constraints in issue params', async () => {
  const allowedValues = ['IA-Desktop', 'IA-Mobile'];
  const schema = {
    type: 'object',
    properties: {
      client: { enum: allowedValues },
      count: { minimum: 1 },
      email: { type: 'string', format: 'email' },
    },
  };
  const source = document({ 'application/json': { schema } });
  const check = await createValidator(source, { validateRequests: { collectAllIssues: true } });
  const headers = { 'content-type': 'application/json' };
  const body = { client: 'other', count: 0, email: 'invalid' };

  const result = await check.validateRequest({ ...input, headers, body });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: {
      issues: [
        { in: 'body', path: '/client', code: 'enum', params: { allowedValues } },
        { in: 'body', path: '/count', code: 'minimum', params: { limit: 1 } },
        { in: 'body', path: '/email', code: 'format', params: { format: 'email' } },
      ],
    },
  });
});

it('shares repeated enum details only within one validation result', async () => {
  const schema = { type: 'array', items: { enum: ['red', 'blue'] } };
  const source = document({ 'application/json': { schema } });
  const check = await createValidator(source, { validateRequests: { collectAllIssues: true } });
  const headers = { 'content-type': 'application/json' };
  const requestInput = { ...input, headers, body: ['green', 'yellow'] };

  const first = await check.validateRequest(requestInput);
  const second = await check.validateRequest(requestInput);

  expect.assert(first.kind === 'invalid' && second.kind === 'invalid');
  const issues = first.error.issues;
  expect(issues).toMatchObject([
    { in: 'body', path: '/0', code: 'enum' },
    { in: 'body', path: '/1', code: 'enum' },
  ]);
  const values = issues[0]?.params?.allowedValues;
  expect(values).toEqual(['red', 'blue']);
  expect(values).toBe(issues[1]?.params?.allowedValues);
  expect(values).not.toBe(second.error.issues[0]?.params?.allowedValues);
});

const operation = { responses: { 200: { description: 'OK' } } };
const withoutBody = {
  openapi: '3.1.0',
  info: { title: 'Undeclared bodies', version: '1' },
  paths: { '/': { get: operation, head: operation, delete: operation, post: operation } },
};
const undeclared = await createValidator(withoutBody);

it.each(['GET', 'HEAD', 'DELETE'])(
  'ignores an undeclared %s body without reading it',
  async (method) => {
    const readBody = vi.fn<() => Promise<unknown>>();
    const headers = { 'content-type': 'application/json' };
    const message = { method, path: '/', headers };

    const unread = await undeclared.validateRequest(message, { readBody });
    const parsed = await undeclared.validateRequest({ ...message, body: { unchecked: true } });

    expect(readBody).not.toHaveBeenCalled();
    expect(unread).toMatchObject({ kind: 'valid', values: { body: undefined } });
    expect(parsed).toMatchObject({ kind: 'valid', values: { body: undefined } });
  },
);

it('rejects an undeclared POST body', async () => {
  const headers = { 'content-type': 'application/json' };
  const result = await undeclared.validateRequest({ ...input, headers, body: {} });

  expect(result).toMatchObject({
    error: {
      status: 415,
      issues: [{ in: 'header', path: '/content-type', code: 'unsupported_media_type' }],
    },
  });
});

it('checks a GET body that the operation declares', async () => {
  const requestBody = { content: { 'application/json': { schema: { type: 'object' } } } };
  const get = { ...operation, requestBody };
  const declared = await createValidator({ ...withoutBody, paths: { '/': { get } } });
  const headers = { 'content-type': 'application/json' };

  const result = await declared.validateRequest({ method: 'GET', path: '/', headers, body: 1 });

  expect(result).toMatchObject({ error: { issues: [{ in: 'body', path: '', code: 'type' }] } });
});
