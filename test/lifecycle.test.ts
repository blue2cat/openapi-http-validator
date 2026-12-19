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
  responses: { removeAdditional: true },
} satisfies ValidatorOptions;
const url = '/pets/%32?count=3';
const json = 'application/json';
const data = '{"name":"Pip"}';
const output = { name: 'Pip', secret: true };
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
    const expected =
      status === 201 ? { name: 'Pip' } : { issues: [{ in: location, path: pointer, code }] };
    expect(results).toHaveLength(1);
    for (const response of results) {
      expect(response.status).toBe(status);
      expect(response.body).toMatchObject(expected);
      expect(response.body).not.toHaveProperty('secret');
    }
    expect(output.secret).toBe(true);
  },
);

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
  const other = await createValidator(spec, options);
  expect(() => other.validateResponse(result.operation, { status: 201, body: output })).toThrow(
    TypeError,
  );
});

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
