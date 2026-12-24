import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { describe, expect, it, vi } from 'vitest';

import { createMiddleware as createFetch } from '../src/fetch.ts';
import { createMiddleware, type Variables, type WebOptions } from '../src/hono.ts';

const pet = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer' } },
};
const json = { 'application/json': { schema: pet } };
const responses = { 200: { description: 'Pet', content: json } };
const id = { name: 'id', in: 'path', required: true, schema: { type: 'integer' } };
const tag = { required: true, schema: { type: 'string' } };
const taggedResponses = { 200: { ...responses[200], headers: { 'X-Tag': tag } } };
const paths = {
  '/pets/{id}': { parameters: [id], get: { responses }, head: { responses } },
  '/tagged': { get: { responses }, head: { responses: taggedResponses } },
  '/undeclared': { post: { responses } },
  '/optional': { post: { requestBody: { content: json }, responses } },
  '/required': { post: { requestBody: { required: true, content: json }, responses } },
  '/secure': { post: { security: [{ token: [] }], responses } },
};

function document(basePath = '/') {
  return {
    openapi: '3.1.0',
    info: { title: 'Pets', version: '1' },
    servers: [{ url: basePath }],
    paths,
    components: { securitySchemes: { token: { type: 'http', scheme: 'bearer' } } },
  };
}

function createApp() {
  const app = new Hono<{ Variables: Variables }>();
  app.onError((error, context) => context.json({ error: error.message }, 500));
  return app;
}

async function withServer(
  fetchHandler: (request: Request) => Response | Promise<Response>,
  use: (origin: string) => Promise<void>,
) {
  const { promise: listening, resolve } = Promise.withResolvers<number>();
  const options = { fetch: fetchHandler, port: 0, hostname: '127.0.0.1' };
  const server = serve(options, ({ port }) => {
    resolve(port);
  });
  try {
    const port = await listening;
    await use(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
  }
}

const missingBody = { issues: [{ in: 'body', path: '', code: 'required' }] };
const wrongType = {
  issues: [{ in: 'header', path: '/content-type', code: 'unsupported_media_type' }],
};
const jsonType = { 'content-type': 'application/json' };

describe.each(['Fetch', 'Hono'])('%s requests on a Node server', (adapter) => {
  async function createHandler() {
    if (adapter === 'Fetch') {
      const validate = await createFetch(document());
      return (request: Request) => validate(request, () => Response.json({ id: 1 }));
    }

    const app = createApp();
    app.use(await createMiddleware(document()));
    app.post('*', async (context) => {
      const text = await context.req.text();
      return context.json({ id: 1, text });
    });
    return app.fetch;
  }

  it.each([
    ['/undeclared', {}, 200],
    ['/undeclared', jsonType, 200],
    ['/optional', {}, 200],
    ['/optional', jsonType, 200],
  ])('accepts an absent body at %s with headers %j', async (path, headers, status) => {
    const handler = await createHandler();

    await withServer(handler, async (origin) => {
      const response = await fetch(origin + path, { method: 'POST', headers });
      const body = await response.json();

      expect(response.status).toBe(status);
      expect(body).toMatchObject({ id: 1 });
    });
  });

  it('reports a missing required body instead of its media type', async () => {
    const handler = await createHandler();

    await withServer(handler, async (origin) => {
      const response = await fetch(origin + '/required', { method: 'POST' });

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual(missingBody);
    });
  });

  it('still rejects a present body without a declared type', async () => {
    const handler = await createHandler();

    await withServer(handler, async (origin) => {
      const body = new Uint8Array([123, 125]);
      const sized = await fetch(origin + '/undeclared', { method: 'POST', body });
      const stream = new Blob([body]).stream();
      const init = { method: 'POST', body: stream, duplex: 'half' } as const;
      const chunked = await fetch(origin + '/undeclared', init);

      expect(sized.status).toBe(415);
      await expect(sized.json()).resolves.toEqual(wrongType);
      expect(chunked.status).toBe(415);
      await expect(chunked.json()).resolves.toEqual(wrongType);
    });
  });
});

it('authenticates before checking whether a stream is empty', async () => {
  const validate = await createFetch(document());
  const pull = vi.fn<() => void>();
  const body = new ReadableStream({ pull }, { highWaterMark: 0 });
  const init = { method: 'POST', body, duplex: 'half' } as const;
  const request = new Request('http://localhost/secure', init);

  const response = await validate(request, () => Response.json({ id: 1 }));

  expect(response.status).toBe(401);
  expect(pull).not.toHaveBeenCalled();
});

it.each([
  ['/v1/pets/1', 1],
  ['/v2/pets/2', 2],
])('keeps the values for %s with one validator per document', async (path, expected) => {
  const app = createApp();
  app.use(await createMiddleware(document('/v1')));
  app.use(await createMiddleware(document('/v2')));
  app.get('/:version/pets/:id', (context) => {
    const values = context.get('openapi');
    return context.json({ id: values?.path.id });
  });

  const response = await app.request(path);

  await expect(response.json()).resolves.toEqual({ id: expected });
});

describe('HEAD with response validation', () => {
  it('accepts the body of the GET handler that Hono runs', async () => {
    const app = createApp();
    app.use(await createMiddleware(document(), { validateResponses: true }));
    app.get('/pets/:id', (context) => context.json({ id: 1 }));

    const response = await app.request('/pets/1', { method: 'HEAD' });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json');
    await expect(response.text()).resolves.toBe('');
  });

  it('still checks the headers', async () => {
    const app = createApp();
    app.use(await createMiddleware(document(), { validateResponses: true }));
    app.get('/tagged', (context) => context.json({ id: 1 }));

    const response = await app.request('/tagged', { method: 'HEAD' });

    expect(response.status).toBe(500);
  });
});

describe.each([
  { name: 'only c.header()', useCors: false },
  { name: 'c.header() and cors()', useCors: true },
])('rejections after $name', ({ useCors }) => {
  async function createRejectingApp(options: WebOptions) {
    const app = createApp();
    app.use(async (context, next) => {
      context.header('X-Request-Id', 'r1');
      context.header('Content-Encoding', 'identity');
      context.header('ETag', '"outer"');
      context.header('Set-Cookie', 'outer=1');
      context.header('Set-Cookie', 'outer=2', { append: true });
      await next();
    });
    if (useCors) {
      app.use(cors());
    }
    app.use(await createMiddleware(document(), options));
    app.get('/pets/:id', (context) => {
      context.header('X-Request-Id', 'changed');
      context.header('X-Secret', 'handler');
      context.header('Set-Cookie', 'handler=1', { append: true });
      return context.json({ id: 'secret' });
    });
    return app;
  }

  it.each([
    { reason: 'request', path: '/pets/x', status: 400 },
    { reason: 'response', path: '/pets/1', status: 500 },
    { reason: 'method', path: '/undeclared', status: 405 },
  ])('keeps outer headers on an invalid $reason', async ({ path, status }) => {
    const app = await createRejectingApp({ validateResponses: true });

    const response = await app.request(path);

    expect(response.status).toBe(status);
    expect(response.headers.get('x-request-id')).toBe('r1');
    expect(response.headers.getSetCookie()).toEqual(['outer=1', 'outer=2']);
    expect(response.headers.get('access-control-allow-origin')).toBe(useCors ? '*' : null);
    expect(response.headers.get('allow')).toBe(status === 405 ? 'POST' : null);
    expect(response.headers.get('content-type')).toBe('application/json');
    for (const name of ['x-secret', 'etag', 'content-encoding']) {
      expect(response.headers.has(name)).toBe(false);
    }
  });
});

it.each([{}, { validateResponses: true }])(
  'lets Hono report a handler that returns nothing (%j)',
  async (options) => {
    const app = createApp();
    app.use(await createMiddleware(document(), options));
    // A JavaScript handler can forget to return its response.
    const forgetful = vi.fn<() => Response>();
    app.get('/pets/:id', forgetful);

    const response = await app.request('/pets/1');

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: expect.stringContaining('not finalized') as unknown,
    });
  },
);
