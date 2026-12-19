import { it, expect, vi } from 'vitest';

import { createValidator, type ValidatorOptions } from '../src/index.ts';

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
  security: {
    handlers: { token: ({ request: input }) => input.headers?.authorization === 'Bearer good' },
  },
} satisfies ValidatorOptions;
const url = '/pets/%32?count=3';
const json = 'application/json';
const data = '{"name":"Pip"}';
const validator = await createValidator(spec, options);

function checkValues(values: unknown) {
  expect(values).toMatchObject({ path: { id: 2 }, query: { count: 3 }, body: { name: 'Pip' } });
}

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
  'validates the core exchange for %j',
  async ([path, body, type, token, status, location, pointer, code]) => {
    const headers = { 'content-type': type, ...(token ? { authorization: token } : {}) };
    const [pathname = '', query = ''] = path.split('?');

    const result = await validator.validateRequest(
      { method: 'POST', path: pathname, query, headers },
      body === undefined ? {} : { readBody: async () => JSON.parse(body) as unknown },
    );

    if (status === 201) {
      if (result.kind !== 'valid') {
        throw new Error('Expected a valid request');
      }
      checkValues(result.values);
      return;
    }
    expect(result).toMatchObject({
      kind: 'invalid',
      error: { status, issues: [{ in: location, path: pointer, code }] },
    });
  },
);

it('honors a handler rejection before reading the body', async () => {
  const context = {};
  const token = vi.fn<() => Promise<boolean>>().mockRejectedValue({ status: 403 });
  const secured = await createValidator(spec, { security: { handlers: { token } } });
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
