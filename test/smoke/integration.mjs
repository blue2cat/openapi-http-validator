import assert from 'node:assert/strict';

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
const requests = { coerceBody: true };

export async function registerTests(test, serve) {
  test('the core coerces a copy of an OpenAPI 3.0 request', async () => {
    const document = { ...spec, openapi: '3.0.3' };
    const validator = await createValidator(document, { requests });
    const body = Object.freeze({ count: '3' });

    const result = await validator.validateRequest({
      method: 'POST',
      path: '/items/7',
      headers,
      body,
    });

    assert.equal(result.kind, 'valid');
    assert.deepEqual(result.values.path, { id: 7 });
    assert.deepEqual(result.values.body, { count: 3 });
    assert.equal(body.count, '3');
  });

  await registerFetchTests(test, serve);
  registerHonoTests(test);
}

async function registerFetchTests(test, serve) {
  const validate = await createFetch(spec, {
    requests,
    responses: { coerceBody: true },
    maxBodyBytes: 32,
  });

  async function post(body, handler) {
    const server = serve((request) => validate(request, handler));

    try {
      const url = new URL('/items/7', server.url);
      const response = await fetch(url, { method: 'POST', headers, body });
      const json = await response.json();
      return { status: response.status, headers: response.headers, json };
    } finally {
      await server.stop();
    }
  }

  test('sends transformed JSON and removes the stale ETag', async () => {
    const response = await post('{"count":"3"}', ({ path, body }) => {
      const count = String(path.id + body.count);
      return Response.json({ count }, { headers: { etag: '"original"' } });
    });

    assert.equal(response.status, 200);
    assert.deepEqual(response.json, { count: 10 });
    assert.equal(response.headers.has('etag'), false);
  });

  const invalidRequests = [
    ['{', 400, '', 'malformed_json'],
    ['{"count":"bad"}', 400, '/count', 'type'],
    ['{"count":1,"extra":"too long for this limit"}', 413, '', 'body_too_large'],
  ];
  for (const [body, status, path, code] of invalidRequests) {
    test(`rejects ${body} before calling the handler`, async () => {
      const response = await post(body, () => {
        throw new Error('Unexpected handler call');
      });

      assert.equal(response.status, status);
      assert.deepEqual(response.json, { issues: [{ in: 'body', path, code }] });
    });
  }

  test('replaces invalid responses without leaking downstream headers', async () => {
    const response = await post('{"count":3}', () =>
      Response.json({ count: 'bad' }, { headers: { 'x-private': 'secret' } }),
    );

    assert.equal(response.status, 500);
    assert.equal(response.headers.has('x-private'), false);
    assert.deepEqual(response.json, { issues: [{ in: 'response', path: '/count', code: 'type' }] });
  });
}

function registerHonoTests(test) {
  test('Hono keeps the original JSON available alongside the validated body', async () => {
    const app = new Hono();
    const validate = await createHono(spec, { requests, responses: true });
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

    assert.equal(response.status, 200);
    const json = await response.json();
    assert.deepEqual(json, { count: 3, original: { count: '3' } });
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

    assert.equal(response.status, 400);
    const json = await response.json();
    assert.deepEqual(json, {
      issues: [{ in: 'path', path: '/id', code: 'type' }],
    });
  });
}
