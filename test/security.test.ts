import express from 'express';
import express4 from 'express4';
import request from 'supertest';
import { expect, it, vi } from 'vitest';

import { middleware } from '../src/express.ts';
import { createMiddleware } from '../src/fetch.ts';
import { createValidator, type SecurityHandler } from '../src/index.ts';

const responses = { 200: { description: 'OK' } };
const securitySchemes = {
  basic: { type: 'http', scheme: 'Basic' },
  session: { type: 'apiKey', in: 'cookie', name: 'Session' },
  key: { type: 'apiKey', in: 'query', name: 'api/key~' },
  token: { type: 'http', scheme: 'bearer' },
};
const spec = {
  openapi: '3.1.0',
  info: { title: 'Security', version: '1' },
  components: { securitySchemes },
  security: [{ session: [], key: [] }, { basic: [] }],
  paths: {
    '/': { get: { responses } },
    '/public': { get: { responses, security: [] } },
    '/optional': { get: { responses, security: [{}, { session: [], key: [] }] } },
    '/token': { get: { responses, security: [{ token: [] }] } },
  },
};
const input = { method: 'GET', path: '/' };
const credentials = { cookies: { Session: 'id' }, query: 'api%2Fkey~=ok' };

it('requires all credentials in a group before invoking any handler', async () => {
  const session = vi.fn<SecurityHandler>(() => true);
  const basic = vi.fn<SecurityHandler>(() => true);
  const handlers = { basic, session, key: () => true, token: () => true };
  const validator = await createValidator(spec, { validateSecurity: { handlers } });

  const partial = await validator.validateRequest({ ...input, cookies: credentials.cookies });
  const alternative = await validator.validateRequest({
    ...input,
    headers: { Authorization: 'bAsIc abc' },
  });

  expect(partial).toMatchObject({
    kind: 'invalid',
    error: { status: 401, issues: [{ in: 'query', path: '/api~1key~0', code: 'unauthorized' }] },
  });
  expect(alternative.kind).toBe('valid');
  expect(session).not.toHaveBeenCalled();
  expect(basic).toHaveBeenCalledOnce();
});

it('allows anonymous access only when all relevant credentials are absent', async () => {
  const validator = await createValidator(spec);
  const optional = { ...input, path: '/optional' };
  const anonymous = await validator.validateRequest(optional);
  const partial = await validator.validateRequest({ ...optional, query: credentials.query });
  const complete = await validator.validateRequest({ ...optional, ...credentials });
  const override = await validator.validateRequest({
    ...input,
    path: '/public',
    query: credentials.query,
  });

  expect(anonymous.kind).toBe('valid');
  expect(partial).toMatchObject({
    kind: 'invalid',
    error: { status: 401, issues: [{ in: 'cookie', path: '/Session', code: 'unauthorized' }] },
  });
  expect(complete).toMatchObject({
    kind: 'valid',
    values: { query: { 'api/key~': 'ok' }, cookies: credentials.cookies },
  });
  expect(override).toMatchObject({
    kind: 'invalid',
    error: {
      status: 400,
      issues: [{ in: 'query', path: '/api~1key~0', code: 'unknown_parameter' }],
    },
  });
});

it.each(['api/key~=', 'api/key~=%20', 'api/key~=one&api/key~=two'])(
  'rejects ambiguous or blank query credentials %s',
  async (query) => {
    const validator = await createValidator(spec);
    const result = await validator.validateRequest({ ...input, ...credentials, query });

    expect(result).toMatchObject({
      kind: 'invalid',
      error: { status: 401, issues: [{ in: 'query', path: '/api~1key~0', code: 'unauthorized' }] },
    });
  },
);

it('keeps a handler denial ahead of missing alternatives and accepts another successful scheme', async () => {
  const key = vi.fn<SecurityHandler>().mockRejectedValue({ status: 403 });
  const handlers = { basic: () => true, session: () => true, key, token: () => false };
  const validator = await createValidator(spec, { validateSecurity: { handlers } });
  const denied = await validator.validateRequest({
    ...input,
    ...credentials,
    query: credentials.query + '&extra=1',
  });
  const accepted = await validator.validateRequest({
    ...input,
    ...credentials,
    headers: { authorization: 'Basic abc' },
  });

  expect(denied).toMatchObject({
    kind: 'invalid',
    error: { status: 403, issues: [{ in: 'query', path: '/api~1key~0', code: 'forbidden' }] },
  });
  expect(accepted.kind).toBe('valid');
});

it('requires handler coverage for every alternative at startup', async () => {
  const handlers = { basic: () => true, session: () => true, token: () => true };
  await expect(createValidator(spec, { validateSecurity: { handlers } })).rejects.toThrow(
    TypeError,
  );
});

it.each([
  { type: 'openIdConnect', openIdConnectUrl: 'https://example.org/openid' },
  {
    type: 'oauth2',
    flows: {
      clientCredentials: { tokenUrl: 'https://example.org/token', scopes: { read: 'read' } },
    },
  },
])(
  'passes scopes and context to a $type handler and propagates unexpected failures',
  async (scheme) => {
    const secured = {
      ...spec,
      components: { securitySchemes: { auth: scheme } },
      security: [{ auth: ['read'] }],
      paths: { '/': { get: { responses } } },
    };
    const failure = new Error('unavailable');
    const auth = vi
      .fn<SecurityHandler>()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(failure);
    const validator = await createValidator(secured, { validateSecurity: { handlers: { auth } } });
    const context = {};
    const authenticated = { ...input, headers: { authorization: 'Bearer abc' } };
    const missing = await validator.validateRequest(input);
    const rejected = await validator.validateRequest(authenticated, { context });

    expect(missing).toMatchObject({
      kind: 'invalid',
      error: {
        status: 401,
        issues: [{ in: 'header', path: '/authorization', code: 'unauthorized' }],
      },
    });
    expect(auth).toHaveBeenCalledExactlyOnceWith({
      request: authenticated,
      scheme,
      name: 'auth',
      scopes: ['read'],
      context,
    });
    expect(rejected).toMatchObject({
      kind: 'invalid',
      error: {
        status: 401,
        issues: [{ in: 'header', path: '/authorization', code: 'unauthorized' }],
      },
    });
    await expect(validator.validateRequest(authenticated)).rejects.toBe(failure);
  },
);

it('reads cookie API keys in Fetch and preserves encoded separators', async () => {
  const validate = await createMiddleware(spec);
  const url = 'https://example.org/?' + credentials.query;
  const headers = { cookie: 'other=1; Session=abc%3Bdef%3D' };
  const response = await validate(new Request(url, { headers }), (values) =>
    Response.json(values?.cookies),
  );
  expect(await response.json()).toEqual({ other: '1', Session: 'abc;def=' });
});

function send(_req: unknown, res: express.Response | express4.Response) {
  res.sendStatus(200);
}
type Validate = ReturnType<typeof middleware>;
it.each([
  (validate: Validate) => express4().use(validate).get('/token', send),
  (validate: Validate) => express().use(validate).get('/token', send),
])('limits the named bearer cookie fallback to Express %#', async (framework) => {
  const token = { type: 'http', scheme: 'bearer', name: 'session' };
  const apiSpec = { ...spec, components: { securitySchemes: { ...securitySchemes, token } } };
  const validator = await createValidator(apiSpec, { validateSpec: false });
  const core = await validator.validateRequest({
    ...input,
    path: '/token',
    cookies: { session: 'abc' },
  });
  expect(core).toMatchObject({
    kind: 'invalid',
    error: {
      status: 401,
      issues: [{ in: 'header', path: '/authorization', code: 'unauthorized' }],
    },
  });

  const validate = middleware({ apiSpec, validateSpec: false });
  const app = framework(validate);
  await request(app).get('/token').set('Cookie', 'session=abc').expect(200);
  await request(app)
    .get('/token')
    .set('Cookie', 'session=abc')
    .set('Authorization', 'Basic abc')
    .expect(401);
});

it('gives handlers only the documented input fields', async () => {
  const received: string[][] = [];
  function accept(handlerInput: object) {
    received.push(Object.keys(handlerInput).toSorted());
    return true;
  }
  const handlers = { basic: accept, session: accept, key: accept, token: accept };
  const validator = await createValidator(spec, { validateSecurity: { handlers } });

  await validator.validateRequest({ ...input, ...credentials });

  expect(received.length).toBeGreaterThan(0);
  for (const fields of received) {
    expect(fields).toEqual(['context', 'name', 'request', 'scheme', 'scopes']);
  }
});
