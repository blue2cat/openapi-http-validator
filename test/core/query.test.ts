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
const validator = await createValidator(spec, { validateRequests: { collectAllIssues: true } });
const request = { method: 'GET', path: '/' };

const tags = { type: 'array', items: { type: 'integer' } };
const schemas = {
  Tags: { ...tags, $anchor: 'tags' },
  Embedded: { ...tags, $id: 'https://example.com/tags' },
  Filters: { $defs: { Filter: { ...filter, $anchor: 'filter' } } },
};

function querySpec(name: string, schema: object) {
  const parameter = { in: 'query', name, style: 'form', schema };
  const get = { parameters: [parameter], responses };
  return { ...spec, components: { schemas }, paths: { '/': { get } } };
}

it.each([
  ['inline', tags],
  ['component pointer', { $ref: '#/components/schemas/Tags' }],
  ['anchor', { $ref: '#tags' }],
  ['embedded resource', { $ref: 'https://example.com/tags' }],
  ['external reference chain', { $ref: './schemas/list.json' }],
] as const)('parses form arrays with %s', async (_, schema) => {
  const source = querySpec('tag', schema);
  const external = new Map<string, object>([
    [
      'file:///api/schemas/list.json',
      { $id: 'file:///api/schemas/list.json', $ref: './tags.json#tags' },
    ],
    ['file:///api/schemas/tags.json', schemas.Tags],
  ]);
  const compiled = await createValidator(source, {
    documentUrl: 'file:///api/openapi.yaml',
    readDocument: async (url) => external.get(url),
  });

  const valid = await compiled.validateRequest({ ...request, query: 'tag=1&tag=2' });
  const invalid = await compiled.validateRequest({ ...request, query: 'tag=1&tag=bad' });

  expect(valid).toMatchObject({ kind: 'valid', values: { query: { tag: [1, 2] } } });
  expect(invalid).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'query', path: '/tag/1', code: 'type' }] },
  });
});

it('collects exploded object properties through a nested anchor', async () => {
  const source = querySpec('filter', { allOf: [{ $ref: '#filter' }] });
  const compiled = await createValidator(source);

  const valid = await compiled.validateRequest({ ...request, query: 'count=2' });
  const invalid = await compiled.validateRequest({ ...request, query: 'count=bad' });

  expect(valid).toMatchObject({ kind: 'valid', values: { query: { filter: { count: 2 } } } });
  expect(invalid).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'query', path: '/filter/count', code: 'type' }] },
  });
});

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

const deep = {
  in: 'query',
  name: 'q',
  style: 'deepObject',
  explode: true,
  schema: { ...filter, additionalProperties: false },
};
const getDeep = { parameters: [...parameters, deep], responses };
const deepSpec = { ...spec, paths: { '/': { get: getDeep } } };
const deepValidator = await createValidator(deepSpec);

it('groups deepObject properties alongside literal names and exploded form fields', async () => {
  const query = 'q%5Bcount%5D=2&q[label]=a%26b&q[name]=literal&count=3';
  const result = await deepValidator.validateRequest({ ...request, query });

  expect(result).toMatchObject({
    kind: 'valid',
    values: {
      query: { q: { count: 2, label: 'a&b' }, 'q[name]': 'literal', search: { count: 3 } },
    },
  });
});

it.each([
  ['q=raw', '/q', 'type'],
  ['q[count]=1&q%5Bcount%5D=2', '/q', 'type'],
  ['q[count]=', '/q', 'empty_value'],
  ['q[count]=!', '/q', 'reserved_character'],
  ['q[count]=bad', '/q/count', 'type'],
  ['q[label]=test', '/q/count', 'required'],
  ['q[count]=1&q[a/b~]=2', '/q/a~1b~0', 'additionalProperties'],
  ['q[count][0]=1', '/q[count][0]', 'unknown_parameter'],
])('rejects invalid deepObject input %s', async (query, path, code) => {
  const result = await deepValidator.validateRequest({ ...request, query });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: { status: 400, issues: [{ in: 'query', path, code }] },
  });
});

it.each([{ explode: false }, { schema: strings }])(
  'rejects unsupported deepObject declarations %j',
  async (override) => {
    const get = { parameters: [{ ...deep, ...override }], responses };

    await expect(createValidator({ ...spec, paths: { '/': { get } } })).rejects.toThrow(TypeError);
  },
);

it('requires a deepObject parameter with a referenced schema and applies property defaults', async () => {
  const schema = { $ref: '#/components/schemas/Filter' };
  const parameter = { in: 'query', name: 'filter', required: true, style: 'deepObject', schema };
  const get = { parameters: [parameter], responses };
  const properties = { ...filter.properties, label: { type: 'string', default: 'new' } };
  const components = { schemas: { Filter: { ...filter, properties } } };
  const required = await createValidator({ ...spec, components, paths: { '/': { get } } });

  const missing = await required.validateRequest(request);
  const present = await required.validateRequest({ ...request, query: 'filter[count]=2' });

  expect(missing).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'query', path: '/filter', code: 'required' }] },
  });
  expect(present).toMatchObject({
    kind: 'valid',
    values: { query: { filter: { count: 2, label: 'new' } } },
  });
});

const delimitedParameters = [
  { in: 'query', name: 'spaces', style: 'spaceDelimited', schema: strings },
  { in: 'query', name: 'pipes', style: 'pipeDelimited', schema: strings },
  { in: 'query', name: 'filter', style: 'pipeDelimited', schema: filter },
  { in: 'query', name: 'ids', style: 'spaceDelimited', explode: true, schema: strings },
];
const delimitedGet = { parameters: delimitedParameters, responses };
const delimited = await createValidator({ ...spec, paths: { '/': { get: delimitedGet } } });

it('splits delimited query collections before decoding their items', async () => {
  const query = 'spaces=a%20b+c%2Bd%2520&pipes=a%7Cb|c+d&filter=count|2|label|a%7Cb&ids=a+b&ids=c';
  const result = await delimited.validateRequest({ ...request, query });

  expect(result).toMatchObject({
    kind: 'valid',
    values: {
      query: {
        spaces: ['a', 'b', 'c+d%20'],
        pipes: ['a|b', 'c d'],
        filter: { count: 2, label: 'a|b' },
        ids: ['a b', 'c'],
      },
    },
  });
});

it.each([
  ['pipes=a&pipes=b', '/pipes', 'type'],
  ['filter=count|1|label', '/filter', 'type'],
  ['spaces=a%20!', '/spaces', 'reserved_character'],
  ['pipes=', '/pipes', 'empty_value'],
])('rejects invalid delimited input %s', async (query, path, code) => {
  const result = await delimited.validateRequest({ ...request, query });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'query', path, code }] },
  });
});

it('rejects a delimited scalar at startup', async () => {
  const parameter = { in: 'query', name: 'id', style: 'pipeDelimited', schema: { type: 'string' } };
  const get = { parameters: [parameter], responses };

  await expect(createValidator({ ...spec, paths: { '/': { get } } })).rejects.toThrow(TypeError);
});

it('keeps unknown fields from supplying an unchecked exploded object', async () => {
  const validateRequests = { allowUnknownQueryParameters: true };
  const permissive = await createValidator(spec, { validateRequests });
  const result = await permissive.validateRequest({ ...request, query: 'search=raw' });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'query', path: '/search', code: 'type' }] },
  });
});
