import express from 'express';
import supertest from 'supertest';
import { expect, it } from 'vitest';

import { middleware } from '../src/express.ts';
import { createMiddleware } from '../src/fetch.ts';
import { createValidator } from '../src/index.ts';

const strings = { type: 'array', items: { type: 'string' } };
const preferences = {
  type: 'object',
  properties: { dark: { type: 'boolean' } },
  additionalProperties: false,
};
const parameters = [
  { in: 'cookie', name: 'id', required: true, schema: { type: 'integer' } },
  { in: 'cookie', name: 'tags', schema: strings },
  { in: 'cookie', name: 'list', schema: strings, explode: false },
  { in: 'cookie', name: 'prefs', schema: preferences },
  { in: 'cookie', name: 'saved', schema: preferences, explode: false },
];
const responses = { 200: { description: 'OK' } };
const spec = {
  openapi: '3.1.0',
  info: { title: 'Cookies', version: '1' },
  paths: { '/': { get: { parameters, responses } } },
};
const validator = await createValidator(spec);
const request = { method: 'GET', path: '/' };

it('validates parsed cookies without modifying them or decoding them twice', async () => {
  const cookies = Object.freeze({ id: '3', saved: 'dark,false', dark: 'true', other: 'a+b%20' });
  const headers = { cookie: 'id=s%3Asigned' };
  const result = await validator.validateRequest({ ...request, cookies, headers });

  expect(result).toMatchObject({
    kind: 'valid',
    values: { cookies: { id: 3, saved: { dark: false }, prefs: { dark: true }, other: 'a+b%20' } },
  });
});

it('uses verified Express cookies in preference to the raw signed value', async () => {
  const app = express();
  app.use((input, _response, next) => {
    Object.assign(input, { signedCookies: { id: '3' } });
    next();
  });
  app.use(middleware({ apiSpec: spec }));
  app.get('/', (_input, response) => response.json(response.locals.openapi));

  const result = await supertest(app).get('/').set('Cookie', 'id=s%3Asigned').expect(200);

  expect(result.body).toMatchObject({ cookies: { id: 3 } });
});

it('preserves repeated cookie fields and encoded commas through Fetch', async () => {
  const run = await createMiddleware(spec);
  const cookie = 'id=1; tags=a+b; tags=b%20c; list=x%2Cy,z';
  const input = new Request('https://example.org/', { headers: { cookie } });
  const response = await run(input, (values) => Response.json(values?.cookies));

  expect(await response.json()).toEqual({ id: 1, tags: ['a+b', 'b c'], list: ['x,y', 'z'] });
});

// RFC 6265 section 4.1.1 puts the quotes inside cookie-value. The `cookie` package
// and Hono's `getCookie()` strip them.
it('keeps the double quotes around a cookie value', async () => {
  const run = await createMiddleware(spec);
  const cookie = 'id=1; tags="red"; other="blue"';
  const input = new Request('https://example.org/', { headers: { cookie } });
  const response = await run(input, (values) => Response.json(values?.cookies));

  expect(await response.json()).toEqual({ id: 1, tags: ['"red"'], other: '"blue"' });
});

it.each([
  [{ ID: '1' }, '/id', 'required'],
  [{ id: 'bad' }, '/id', 'type'],
  [{ id: '1', dark: 'maybe' }, '/prefs/dark', 'type'],
  [{ id: '1', saved: 'dark' }, '/saved', 'type'],
] as const)('validates cookie names and properties in %j', async (cookies, path, code) => {
  const result = await validator.validateRequest({ ...request, cookies });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'cookie', path, code }] },
  });
});

it('rejects an unvalidated scalar under an exploded cookie object name', async () => {
  const cookies = { id: '1', prefs: 'raw' };
  const result = await validator.validateRequest({ ...request, cookies });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'cookie', path: '/prefs', code: 'type' }] },
  });
});

it('preserves repeated fields and encoded commas across cookie header lines', async () => {
  const cookies = { id: '1', list: 'a,b,c', tags: 'first' };
  const headers = { Cookie: ['id=1; list=a%2Cb,c; tags=first', 'tags=second'] };
  const result = await validator.validateRequest({ ...request, cookies, headers });

  expect(result).toMatchObject({
    kind: 'valid',
    values: { cookies: { id: 1, list: ['a,b', 'c'], tags: ['first', 'second'] } },
  });
});

it('rejects duplicate scalar cookies across header lines', async () => {
  const cookies = { id: '1' };
  const headers = { cookie: ['id=1', 'id=2'] };
  const result = await validator.validateRequest({ ...request, cookies, headers });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'cookie', path: '/id', code: 'type' }] },
  });
});
