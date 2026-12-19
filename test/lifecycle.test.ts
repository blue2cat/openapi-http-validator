import { it, expect } from 'vitest';

import { createValidator } from '../src/index.ts';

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
};
const spec = {
  openapi: '3.1.0',
  info: { title: 'Pets', version: '1' },
  paths: {
    '/pets/{id}': { post },
  },
  components: {
    schemas: { Pet: pet },
  },
};
const url = '/pets/%32?count=3';
const json = 'application/json';
const data = '{"name":"Pip"}';
const validator = await createValidator(spec);

function checkValues(values: unknown) {
  expect(values).toMatchObject({ path: { id: 2 }, query: { count: 3 }, body: { name: 'Pip' } });
}

it.for([
  [url, data, json, '', 201],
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
