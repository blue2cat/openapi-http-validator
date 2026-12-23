import { describe, expect, test } from 'bun:test';

import { Hono } from 'hono';
import { createValidator } from 'openapi-http-validator';
import { createMiddleware as createFetch } from 'openapi-http-validator/fetch';
import { createMiddleware as createHono } from 'openapi-http-validator/hono';

const schema = {
  type: 'object',
  required: ['count'],
  properties: { count: { type: 'integer' } },
};
const content = { 'application/json': { schema } };
const spec = {
  openapi: '3.1.0',
  info: { title: 'Inventory', version: '1' },
  paths: {
    '/items/{id}': {
      post: {
        parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'integer' } }],
        requestBody: { required: true, content },
        responses: { 200: { description: 'Updated inventory', content } },
      },
    },
  },
};
const headers = { 'content-type': 'application/json' };
const validateRequests = { coerceBody: true };

test('the core coerces a copy of an OpenAPI 3.0 request', async () => {
  const document = { ...spec, openapi: '3.0.3' };
  const validator = await createValidator(document, { validateRequests });
  const body = Object.freeze({ count: '3' });

  const result = await validator.validateRequest({
    method: 'POST',
    path: '/items/7',
    headers,
    body,
  });

  expect(result).toMatchObject({
    kind: 'valid',
    values: { path: { id: 7 }, body: { count: 3 } },
  });
  expect(body.count).toBe('3');
});

describe('Fetch middleware on Bun.serve', async () => {
  const validate = await createFetch(spec, {
    validateRequests,
    validateResponses: { coerceBody: true },
    maxRequestBodyBytes: 32,
  });

  async function post(body, handler) {
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: (request) => validate(request, handler),
    });

    try {
      const url = new URL('/items/7', server.url);
      const response = await fetch(url, { method: 'POST', headers, body });
      const json = await response.json();
      return { status: response.status, headers: response.headers, json };
    } finally {
      await server.stop(true);
    }
  }

  test('sends transformed JSON and removes the stale ETag', async () => {
    const response = await post('{"count":"3"}', ({ path, body }) => {
      const count = String(path.id + body.count);
      return Response.json({ count }, { headers: { etag: '"original"' } });
    });

    expect(response.status).toBe(200);
    expect(response.json).toEqual({ count: 10 });
    expect(response.headers.has('etag')).toBe(false);
  });

  test.each([
    ['{', 400, '', 'malformed_json'],
    ['{"count":"bad"}', 400, '/count', 'type'],
    ['{"count":1,"extra":"too long for this limit"}', 413, '', 'body_too_large'],
  ])('rejects %s before calling the handler', async (body, status, path, code) => {
    const response = await post(body, () => {
      throw new Error('Unexpected handler call');
    });

    expect(response.status).toBe(status);
    expect(response.json).toEqual({ issues: [{ in: 'body', path, code }] });
  });

  test('replaces invalid responses without leaking downstream headers', async () => {
    const response = await post('{"count":3}', () =>
      Response.json({ count: 'bad' }, { headers: { 'x-private': 'secret' } }),
    );

    expect(response.status).toBe(500);
    expect(response.headers.has('x-private')).toBe(false);
    expect(response.json).toEqual({ issues: [{ in: 'response', path: '/count', code: 'type' }] });
  });
});

test('Hono keeps the original JSON available alongside the validated body', async () => {
  const app = new Hono();
  const validate = await createHono(spec, { validateRequests, validateResponses: true });
  app.use(validate);
  app.post('/items/:id', async (context) => {
    const { body } = context.get('openapi');
    const original = await context.req.json();
    return context.json({ count: body.count, original });
  });

  const response = await app.request('/items/7', {
    method: 'POST',
    headers,
    body: '{"count":"3"}',
  });

  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({ count: 3, original: { count: '3' } });
});

test('Hono rejects an invalid path parameter before the route runs', async () => {
  const app = new Hono();
  const validate = await createHono(spec);
  app.use(validate);
  app.post('/items/:id', (context) => context.json({ count: 1 }));

  const response = await app.request('/items/invalid', {
    method: 'POST',
    headers,
    body: '{"count":3}',
  });

  expect(response.status).toBe(400);
  await expect(response.json()).resolves.toEqual({
    issues: [{ in: 'path', path: '/id', code: 'type' }],
  });
});
