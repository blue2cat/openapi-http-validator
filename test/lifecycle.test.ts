import express from 'express';
import express4 from 'express4';
import { Hono } from 'hono';
import request from 'supertest';
import { it, expect, vi } from 'vitest';

import { middleware } from '../src/express.ts';
import { createMiddleware as createFetch } from '../src/fetch.ts';
import { createMiddleware as createHono, type Variables } from '../src/hono.ts';
import { createValidator, type ValidatorOptions, type ValidationError } from '../src/index.ts';

const pet = {
  type: 'object',
  properties: { name: { type: 'string' } },
  required: ['name'],
  additionalProperties: false,
};
const content = { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } };
const post = {
  parameters: [
    { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
    { name: 'count', in: 'query', required: true, schema: { type: 'integer' } },
  ],
  requestBody: { required: true, content },
  responses: { 201: { description: 'Created', content } },
  security: [{}, { token: [] }],
};
const spec = {
  openapi: '3.1.0',
  info: { title: 'Pets', version: '1' },
  paths: {
    '/pets/{id}': { post },
    '/private/{id}': { post: { ...post, security: [{ token: [] }] } },
  },
  components: {
    schemas: { Pet: pet },
    securitySchemes: { token: { type: 'http', scheme: 'bearer' } },
  },
};
const options = {
  validateSecurity: {
    handlers: { token: ({ request: input }) => input.headers?.authorization === 'Bearer good' },
  },
  validateResponses: { removeAdditionalProperties: true },
} satisfies ValidatorOptions;
const url = '/pets/%32?count=3';
const json = 'application/json';
const data = '{"name":"Pip"}';
const output = { name: 'Pip', secret: true };
const validator = await createValidator(spec, options);
const fetchMiddleware = await createFetch(spec, options);
const hono = new Hono<{ Variables: Variables }>();
hono.use(await createHono(spec, options));
hono.post('*', async (context) => {
  checkValues(context.get('openapi'));
  const cached: unknown = await context.req.json();
  checkCached(cached);
  return context.json(output, 201);
});

function checkCached(cached: unknown) {
  expect(cached).toEqual({ name: 'Pip' });
}
function checkValues(values: unknown) {
  expect(values).toMatchObject({ path: { id: 2 }, query: { count: 3 }, body: { name: 'Pip' } });
}

const validate = middleware({ apiSpec: spec, ...options, writeBack: true });
function send(req: express.Request | express4.Request, res: express.Response | express4.Response) {
  checkValues(res.locals.openapi);
  expect(req.query).toEqual({ count: 3 });
  expect(req.params.id).toBe('2');
  res.status(201).json(output);
}
function fail(
  error: ValidationError,
  _req: unknown,
  res: express.Response | express4.Response,
  _next: unknown,
) {
  res.status(error.status).json({ issues: error.issues });
}
const app4 = express4();
app4.use('/:group', validate);
app4.post('/:group/:id', send);
app4.use(fail);
const app5 = express();
app5.use('/:group', validate);
app5.post('/:group/:id', send);
app5.use(fail);

it.for([
  [url, data, json, '', 201],
  ['/private/2?count=3', data, json, 'Bearer good', 201],
  ['/private/2?count=3', '{', json, '', 401, 'header', '/authorization', 'unauthorized'],
  [url, '{', json, 'Bearer bad', 401, 'header', '/authorization', 'unauthorized'],
  ['/pets/x', 'bad', 'text/plain', '', 415, 'header', '/content-type', 'unsupported_media_type'],
  [url, '{', json, '', 400, 'body', '', 'malformed_json'],
  [url, undefined, json, '', 400, 'body', '', 'required'],
  [url, 'null', json, '', 400, 'body', '', 'type'],
  ['/pets/2', data, json, '', 400, 'query', '/count', 'required'],
  ['/pets/2?count=x', data, json, '', 400, 'query', '/count', 'type'],
] as const)(
  'agrees across adapters for %j',
  async ([path, body, type, token, status, location, pointer, code]) => {
    const headers = { 'content-type': type, ...(token ? { authorization: token } : {}) };
    const init = { method: 'POST', headers, ...(body === undefined ? {} : { body }) };
    const input = new Request('http://localhost' + path, init);
    const results: { status: number; body: unknown }[] = [];
    const result = await validator.validateRequest(
      { method: 'POST', path: path.split('?')[0] ?? '', query: path.split('?')[1] ?? '', headers },
      body === undefined ? {} : { readBody: async () => JSON.parse(body) as unknown },
    );
    if (result.kind === 'invalid') {
      results.push({ status: result.error.status, body: result.error });
    } else if (result.kind === 'valid') {
      checkValues(result.values);
      const response = validator.validateResponse(result.operation, { status: 201, body: output });

      results.push({ status: 201, body: response.kind === 'valid' ? response.body : undefined });
    }
    const fetched = await fetchMiddleware(input, (values) => {
      checkValues(values);
      return Response.json(output, { status: 201 });
    });
    expect(input.bodyUsed).toBe(body !== undefined && status !== 401 && status !== 415);
    const served = await hono.request(path, init);
    results.push({ status: fetched.status, body: await fetched.json() });
    results.push({ status: served.status, body: await served.json() });
    const requests = [app4, app5].map((app) => request(app).post(path).set(headers).send(body));
    const responses = await Promise.all(requests);
    results.push(...responses);

    const expected =
      status === 201 ? { name: 'Pip' } : { issues: [{ in: location, path: pointer, code }] };
    expect(results).toHaveLength(5);
    for (const response of results) {
      expect(response.status).toBe(status);
      expect(response.body).toMatchObject(expected);
      expect(response.body).not.toHaveProperty('secret');
    }
    expect(output.secret).toBe(true);
  },
);

it('rejects consumed and oversized Fetch bodies before the handler', async () => {
  const limited = await createFetch(spec, { maxRequestBodyBytes: 3 });
  const input = new Request('http://localhost' + url, {
    method: 'POST',
    body: data,
    headers: { 'content-type': json },
  });
  const handler = vi.fn<() => Response>(() => new Response());
  const large = await limited(input, handler);
  const consumed = await limited(input, handler);
  expect(large.status).toBe(413);
  expect(consumed.status).toBe(400);
  expect(handler).not.toHaveBeenCalled();
});

it('propagates the same eager startup failure through ready and next', async () => {
  const broken = middleware({ apiSpec: spec, validateSecurity: { handlers: {} } });
  const app = express();
  app.use(broken);
  const failure = await broken.ready.catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(TypeError);
  app.use((error: unknown, _req: unknown, res: express.Response, _next: unknown) => {
    res.json({ same: error === failure });
  });
  await request(app).post(url).expect({ same: true });
});

it('keeps parsed bodies and nested router params available without write-back', async () => {
  const app = express();
  const router = express.Router({ mergeParams: true });
  app.use(express.json());
  app.use('/:group', router);
  router.post('/:id', middleware({ apiSpec: spec }), (req, res) => {
    res.json({
      params: req.params,
      query: req.query,
      body: req.body as unknown,
      values: res.locals.openapi as unknown,
    });
  });
  const result = await request(app).post(url).send({ name: 'Pip' }).expect(200);
  expect(result.body).toMatchObject({
    params: { group: 'pets', id: '2' },
    query: { count: '3' },
    body: { name: 'Pip' },
    values: { path: { id: 2 }, query: { count: 3 } },
  });
});

it('forwards an invalid Express response once and lets the error handler send JSON', async () => {
  const app = express4();
  app.use(validate);
  app.post('/pets/:id', (_req, res) => {
    res.cookie('session', 'invalid').status(201).json({});
  });
  app.use(fail);
  const result = await request(app).post(url).send({ name: 'Pip' }).expect(500);
  expect(result.headers['set-cookie']).toBeUndefined();
  expect(result.body).toMatchObject({
    issues: [{ in: 'response', path: '/name', code: 'required' }],
  });
});

it('uses the Hono cache when earlier middleware has already read JSON', async () => {
  const app = new Hono<{ Variables: Variables }>();
  app.use(async (context, next) => {
    await context.req.json();
    await next();
  });
  app.use(await createHono(spec, options));
  app.post('*', (context) => context.json(context.get('openapi')?.body, 201));
  const result = await app.request(url, {
    method: 'POST',
    headers: { 'content-type': json },
    body: data,
  });
  expect(result.status).toBe(201);
  await expect(result.json()).resolves.toEqual({ name: 'Pip' });
});

it('replaces invalid Fetch response bodies with stable issues', async () => {
  const input = new Request('http://localhost' + url, {
    method: 'POST',
    headers: { 'content-type': json },
    body: data,
  });
  const result = await fetchMiddleware(input, () => Response.json({}, { status: 201 }));
  expect(result.status).toBe(500);
  await expect(result.json()).resolves.toEqual({
    issues: [{ in: 'response', path: '/name', code: 'required' }],
  });
});

it('keeps Hono response errors separate from the original representation', async () => {
  const app = new Hono<{ Variables: Variables }>();
  app.use(await createHono(spec, options));
  app.post('*', (context) => {
    context.header('ETag', '"invalid"');
    context.header('Set-Cookie', 'session=invalid');
    return context.json({}, 201);
  });
  const response = await app.request(url, {
    method: 'POST',
    headers: { 'content-type': json },
    body: data,
  });
  expect(response.status).toBe(500);
  expect(response.headers.has('etag')).toBe(false);
  expect(response.headers.has('set-cookie')).toBe(false);
  await expect(response.json()).resolves.toEqual({
    issues: [{ in: 'response', path: '/name', code: 'required' }],
  });
});

it('checks a parsed request and rejects an operation from another validator', async () => {
  const input = {
    method: 'POST',
    path: '/pets/2',
    query: 'count=3',
    headers: { 'content-type': json },
    body: { name: 'Pip' },
  };
  const result = await validator.validateRequest(input);
  if (result.kind !== 'valid') {
    throw new Error('Expected a valid request');
  }
  checkValues(result.values);
  expect(result.values.body).not.toBe(input.body);
  const other = await validate.ready;
  expect(() => other.validateResponse(result.operation, { status: 201, body: output })).toThrow(
    TypeError,
  );
});

it('honors a handler rejection before reading the body', async () => {
  const context = {};
  const token = vi.fn<() => Promise<boolean>>().mockRejectedValue({ status: 403 });
  const secured = await createValidator(spec, { validateSecurity: { handlers: { token } } });
  const readBody = vi.fn<() => Promise<unknown>>();
  const input = {
    method: 'POST',
    path: '/private/2',
    headers: { authorization: 'Bearer rejected' },
  };
  const result = await secured.validateRequest(input, { context, readBody });
  expect(token).toHaveBeenCalledWith(expect.objectContaining({ context, name: 'token' }));
  expect(readBody).not.toHaveBeenCalled();
  expect(result).toMatchObject({
    kind: 'invalid',
    error: { status: 403, issues: [{ in: 'header', path: '/authorization', code: 'forbidden' }] },
  });
});

it('reads JSON skipped by the Express 4 parser despite its empty body placeholder', async () => {
  const type = 'application/vnd.pet+json';
  const requestBody = { required: true, content: { [type]: { schema: pet } } };
  const apiSpec = { ...spec, paths: { '/pets/{id}': { post: { ...post, requestBody } } } };
  const app = express4();
  app.use(express4.json());
  app.use(middleware({ apiSpec, writeBack: true }));
  app.post('/pets/:id', (req, res) => {
    res.json(req.body);
  });
  app.use(fail);

  const result = await request(app).post(url).type(type).send(data).expect(200);
  expect(result.body).toEqual({ name: 'Pip' });
});

it('sends the declared JSON type when a handler omits Content-Type', async () => {
  const type = 'application/vnd.pet+json';
  const created = { description: 'Created', content: { [type]: { schema: pet } } };
  const operation = { ...post, responses: { 201: created } };
  const apiSpec = { ...spec, paths: { '/pets/{id}': { post: operation } } };
  const app = express();
  app.use(middleware({ apiSpec, ...options }));
  app.post('/pets/:id', (_req, res) => {
    res.set('ETag', '"old"').status(201).json(output);
  });
  app.use(fail);
  const run = await createFetch(apiSpec, options);
  const input = new Request('http://localhost' + url, {
    method: 'POST',
    headers: { 'content-type': json },
    body: data,
  });
  const bytes = new TextEncoder().encode(data);

  const sent = await request(app).post(url).type(json).send(data).expect(201);
  const fetched = await run(input, () => new Response(bytes, { status: 201 }));

  expect(sent.type).toBe(type);
  expect(sent.headers.etag).not.toBe('"old"');
  expect(sent.body).toEqual({ name: 'Pip' });
  expect(fetched.headers.get('content-type')).toBe(type);
  await expect(fetched.json()).resolves.toEqual({ name: 'Pip' });
});

it('validates plugin routes relative to the mount while preserving Express URLs', async () => {
  const router = express.Router();
  router.use(middleware({ apiSpec: spec, useRequestUrl: true, ignoreUndocumented: true }));
  router.post('/pets/:id', (req, res) => {
    const values: unknown = res.locals.openapi;
    res.json({
      originalUrl: req.originalUrl,
      baseUrl: req.baseUrl,
      url: req.url,
      values,
    });
  });
  router.get('/openapi.json', (_req, res) => {
    res.json(spec);
  });

  const app = express();
  app.use('/api/store', router);
  app.use(fail);

  const valid = await request(app)
    .post('/api/store' + url)
    .type(json)
    .send(data)
    .expect(200);
  expect(valid.body).toMatchObject({
    originalUrl: '/api/store' + url,
    baseUrl: '/api/store',
    url,
    values: { path: { id: 2 }, query: { count: 3 } },
  });

  const invalid = await request(app)
    .post('/api/store/pets/2?count=x')
    .type(json)
    .send(data)
    .expect(400);
  expect(invalid.body).toMatchObject({
    issues: [{ in: 'query', path: '/count', code: 'type' }],
  });
  await request(app).get('/api/store/openapi.json').expect(200, spec);
});
