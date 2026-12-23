import { expect, it } from 'vitest';

import { createValidator } from '../../src/index.ts';

const schema = { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] };
const content = { 'application/problem+json': { schema: { $ref: '#/components/schemas/Item' } } };
const parameters = [
  { in: 'path', name: 'item', required: true, content },
  { in: 'query', name: 'search', content },
  { in: 'header', name: 'X-Item', content },
  { in: 'cookie', name: 'state', content },
  { in: 'query', name: 'raw', content: { 'application/json': {} } },
  { in: 'query', name: 'text', content: { 'text/plain': { schema: { type: 'string' } } } },
];
const responses = { 200: { description: 'OK' } };
const spec = {
  openapi: '3.1.0',
  info: { title: 'Content', version: '1' },
  components: { schemas: { Item: schema } },
  paths: { '/{item}': { get: { parameters, responses } } },
};
const validator = await createValidator(spec, { validateRequests: { collectAllIssues: true } });
const request = { method: 'GET', path: '/%7B%22id%22%3A1%7D' };

it('decodes each content parameter once and preserves JSON types', async () => {
  const query = 'search=%7B%22id%22%3A2%7D&raw=false&text=a%2Cb';
  const headers = { 'X-Item': '{"id":3}' };
  const cookies = { state: '{"id":4}' };
  const result = await validator.validateRequest({ ...request, query, headers, cookies });

  expect(result).toMatchObject({
    kind: 'valid',
    values: {
      path: { item: { id: 1 } },
      query: { search: { id: 2 }, raw: false, text: 'a,b' },
      headers: { 'x-item': { id: 3 } },
      cookies: { state: { id: 4 } },
    },
  });
});

it('reports syntax and schema errors at their parameter locations', async () => {
  const query = 'search=%7B%22id%22%3A%222%22%7D';
  const headers = { 'x-item': '{}' };
  const cookies = { state: 'bad' };
  const result = await validator.validateRequest({
    ...request,
    path: '/bad',
    query,
    headers,
    cookies,
  });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: {
      issues: [
        { in: 'path', path: '/item', code: 'malformed_json' },
        { in: 'query', path: '/search/id', code: 'type' },
        { in: 'header', path: '/x-item/id', code: 'required' },
        { in: 'cookie', path: '/state', code: 'malformed_json' },
      ],
    },
  });
});

it('rejects repeated JSON parameters', async () => {
  const result = await validator.validateRequest({ ...request, query: 'raw=1&raw=2' });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'query', path: '/raw', code: 'type' }] },
  });
});

it('distinguishes an absent required value from JSON null without a schema', async () => {
  const parameter = {
    in: 'query',
    name: 'value',
    required: true,
    content: { 'application/json': {} },
  };
  const paths = { '/': { get: { parameters: [parameter], responses } } };
  const check = await createValidator({ ...spec, openapi: '3.0.3', paths });
  const input = { method: 'GET', path: '/' };

  const missing = await check.validateRequest(input);
  const present = await check.validateRequest({ ...input, query: 'value=null' });

  expect(missing).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'query', path: '/value', code: 'required' }] },
  });
  expect(present).toMatchObject({ kind: 'valid', values: { query: { value: null } } });
});

it('keeps JSON arrays intact and coerces plain text independently', async () => {
  const fields = [
    { in: 'query', name: 'items', content: { 'application/json': { schema: { type: 'array' } } } },
    { in: 'header', name: 'Count', content: { 'text/plain': { schema: { type: 'integer' } } } },
  ];
  const paths = { '/': { get: { parameters: fields, responses } } };
  const check = await createValidator(
    { ...spec, paths },
    { validateRequests: { coerceBody: true } },
  );

  const result = await check.validateRequest({
    method: 'GET',
    path: '/',
    query: 'items=%5B%22a%252Cb%22%2C2%5D',
    headers: { count: '2' },
  });

  expect(result).toMatchObject({
    kind: 'valid',
    values: { query: { items: ['a%2Cb', 2] }, headers: { count: 2 } },
  });
});

it.each([
  { content: {} },
  { content: { 'application/xml': {} } },
  { content: { 'application/*+json': {} } },
  { content: { 'text/plain': {}, 'application/json': {} } },
  { content, schema },
  { content, style: 'form' },
  { content, explode: false },
])(
  'rejects unsupported content declarations at startup even without spec validation (%#)',
  async (declaration) => {
    const parameter = { in: 'query', name: 'filter', ...declaration };
    const paths = { '/': { get: { parameters: [parameter], responses } } };

    await expect(createValidator({ ...spec, paths }, { validateSpec: false })).rejects.toThrow(
      TypeError,
    );
  },
);
