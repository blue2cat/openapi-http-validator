import { expect, it } from 'vitest';

import { createValidator } from '../../src/index.ts';

const strings = { type: 'array', items: { type: 'string' } };
const filter = {
  type: 'object',
  properties: { count: { type: 'integer' }, label: { type: 'string' } },
  required: ['count'],
};
const parameters = [
  { in: 'query', name: 'ids', explode: false, schema: { $ref: '#/components/schemas/Strings' } },
  { in: 'query', name: 'tags', schema: strings },
  { in: 'query', name: 'filter', explode: false, schema: filter },
  { in: 'query', name: 'search', schema: filter },
  { in: 'query', name: 'a/b~', schema: { type: 'string' } },
  {
    in: 'query',
    name: 'q[name]',
    allowEmptyValue: true,
    allowReserved: true,
    schema: { type: 'string' },
  },
];
const responses = { 200: { description: 'OK' } };
const spec = {
  openapi: '3.1.0',
  info: { title: 'Query', version: '1' },
  components: { schemas: { Strings: strings } },
  paths: { '/': { get: { parameters, responses } } },
};
const validator = await createValidator(spec, { requests: { allErrors: true } });
const request = { method: 'GET', path: '/' };

it('splits only raw form delimiters and groups decoded names', async () => {
  const query = 'ids=a%2Cb,c+d&tags=a%26b&%74ags=c%3Dd&filter=count,2,label,a%2Cb&count=3';
  const result = await validator.validateRequest({ ...request, query });

  expect(result).toMatchObject({
    kind: 'valid',
    values: {
      query: {
        ids: ['a,b', 'c d'],
        tags: ['a&b', 'c=d'],
        filter: { count: 2, label: 'a,b' },
        search: { count: 3 },
      },
    },
  });
});

it.each(['', 'x:y!', '%2B'])('respects literal names and query overrides for %s', async (value) => {
  const query = 'q%5Bname%5D=' + value;
  const result = await validator.validateRequest({ ...request, query });

  expect(result).toMatchObject({
    kind: 'valid',
    values: { query: { 'q[name]': value === '%2B' ? '+' : value } },
  });
});

it.each([
  ['ids=1&ids=2', '/ids', 'type'],
  ['tags=1&tags', '/tags', 'empty_value'],
  ['filter=count', '/filter', 'type'],
  ['filter=count,1,count,2', '/filter', 'type'],
  ['filter=count,no', '/filter/count', 'type'],
  ['label=test', '/search/count', 'required'],
  ['a%2Fb~=!', '/a~1b~0', 'reserved_character'],
  ['a%2Fb~=a&a%2Fb~=b', '/a~1b~0', 'type'],
])('rejects invalid form input %s', async (query, path, code) => {
  const result = await validator.validateRequest({ ...request, query });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: { status: 400, issues: [{ in: 'query', path, code }] },
  });
});

it('keeps API keys out of additional object properties', async () => {
  const schema = { type: 'object', additionalProperties: { type: 'integer' } };
  const get = {
    parameters: [{ in: 'query', name: 'options', schema }],
    security: [{ token: [] }],
    responses,
  };
  const token = { type: 'apiKey', in: 'query', name: 'key' };
  const components = { securitySchemes: { token } };
  const secured = await createValidator({ ...spec, components, paths: { '/': { get } } });
  const result = await secured.validateRequest({ ...request, query: 'key=abc&size=4' });

  expect(result).toMatchObject({
    kind: 'valid',
    values: { query: { key: 'abc', options: { size: 4 } } },
  });
});

it('rejects ambiguous exploded properties at startup', async () => {
  const count = { in: 'query', name: 'count', schema: { type: 'string' } };
  const get = { parameters: [...parameters, count], responses };

  await expect(createValidator({ ...spec, paths: { '/': { get } } })).rejects.toThrow(TypeError);
});
