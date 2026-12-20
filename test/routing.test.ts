import express from 'express';
import express4 from 'express4';
import { Hono } from 'hono';
import request from 'supertest';
import { expect, it } from 'vitest';

import { middleware } from '../src/express.ts';
import { createMiddleware, type Variables } from '../src/hono.ts';
import type { ValidationError } from '../src/index.ts';

// The secured literal sits beside a public template, so a validator that
// routes a path differently from the framework skips the token check.
const responses = { 200: { description: 'OK' } };
const id = { name: 'id', in: 'path', required: true, schema: { type: 'string' } };
const spec = {
  openapi: '3.1.0',
  info: { title: 'Routing', version: '1' },
  servers: [{ url: '/v1' }],
  security: [{ token: [] }],
  paths: {
    '/admin': { get: { responses } },
    '/users/me': { get: { responses } },
    '/users/{id}': { get: { parameters: [id], responses, security: [] } },
  },
  components: { securitySchemes: { token: { type: 'http', scheme: 'bearer' } } },
};

function send(_req: unknown, res: express.Response | express4.Response) {
  res.json(res.locals.openapi);
}
function fail(
  error: Error & Partial<ValidationError>,
  _req: unknown,
  res: express.Response | express4.Response,
  _next: unknown,
) {
  res.status(error.status ?? 500).json({ name: error.name, issues: error.issues });
}

type Validate = ReturnType<typeof middleware>;
const frameworks = [
  {
    name: 'Express 4',
    create(validate: Validate, caseSensitive: boolean) {
      const app = express4();
      app.set('case sensitive routing', caseSensitive);
      app.use(validate);
      app.get('/v1/admin', send).get('/v1/users/me', send).get('/v1/users/:id', send);
      return app.use(fail);
    },
  },
  {
    name: 'Express 5',
    create(validate: Validate, caseSensitive: boolean) {
      const app = express();
      app.set('case sensitive routing', caseSensitive);
      app.use(validate);
      app.get('/v1/admin', send).get('/v1/users/me', send).get('/v1/users/:id', send);
      return app.use(fail);
    },
  },
];
const unauthorized = [{ in: 'header', path: '/authorization', code: 'unauthorized' }];

it.for(frameworks)('matches paths case-insensitively like $name', async (framework) => {
  const validate = middleware({ apiSpec: spec });
  const app = framework.create(validate, false);

  const base = await request(app).get('/V1/admin').expect(401);
  const literal = await request(app).get('/v1/users/ME').expect(401);
  const template = await request(app).get('/v1/users/someone').expect(200);

  expect(base.body).toMatchObject({ issues: unauthorized });
  expect(literal.body).toMatchObject({ issues: unauthorized });
  expect(template.body).toMatchObject({ path: { id: 'someone' } });
});

it.for(frameworks)('follows case sensitive routing in $name when asked', async (framework) => {
  const validate = middleware({ apiSpec: spec, caseSensitivePaths: true });
  const app = framework.create(validate, true);

  await request(app).get('/V1/admin').expect(404);
  await request(app).get('/v1/admin').expect(401);
  const template = await request(app).get('/v1/users/ME').expect(200);

  expect(template.body).toMatchObject({ path: { id: 'ME' } });
});

it.for(frameworks)('rejects case sensitive routing in $name by default', async (framework) => {
  const validate = middleware({ apiSpec: spec });
  const app = framework.create(validate, true);

  const response = await request(app).get('/v1/admin').expect(500);

  expect(response.body).toEqual({ name: 'TypeError' });
});

const hono = new Hono<{ Variables: Variables }>();
hono.use(await createMiddleware(spec));
hono.get('/v1/admin', (context) => context.json(context.get('openapi')?.path));
hono.get('/v1/users/me', (context) => context.json(context.get('openapi')?.path));
hono.get('/v1/users/:id', (context) => context.json(context.get('openapi')?.path));

it.for(['/%761/admin', '/v%31/admin', '/v1/%61dmin', '/v1/users/%6De'])(
  'matches %s as Hono routes it',
  async (path) => {
    const response = await hono.request(path);

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      issues: [{ in: 'header', path: '/authorization', code: 'unauthorized' }],
    });
  },
);

it.for([
  ['/v1/users/a%2Fb', 'a/b'],
  ['/v1/users/%2541', '%41'],
  ['/v1/users/%C3%A9', 'é'],
  ['/v1/users/%c3%a9', 'é'],
  ['/v1/users/a%20b', 'a b'],
  ['/v1/users/a%5Cb', 'a\\b'],
] as const)('decodes the Hono path parameter in %s once', async ([path, value]) => {
  const response = await hono.request(path);

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ id: value });
});
