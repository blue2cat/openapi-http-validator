import { expect, it, vi } from 'vitest';

import { loadSource } from '../../src/core/documents/source.ts';
import { compileOperations } from '../../src/core/operations.ts';

const info = { title: 'Pets', version: '1' };

it('prepares each operation once and accepts only its own handles', async () => {
  const definition = { responses: { 200: { description: 'ok' } } };
  const source = await loadSource(
    {
      openapi: '3.1.0',
      paths: { '/a': { get: definition }, '/b': { get: definition } },
    },
    { validateSpec: false },
  );
  const validate = vi.fn<() => void>();
  const prepare = vi.fn<() => { validate: typeof validate }>(() => ({ validate }));
  const first = compileOperations(source, prepare);
  const second = compileOperations(source, () => ({ validate }));
  const [entry] = first.entries;
  expect.assert(entry);
  const { operation } = entry;

  definition.responses[200].description = 'changed';

  expect(operation).toMatchObject({
    method: 'GET',
    path: '/a',
    operationId: undefined,
    requestMediaTypes: [],
    definition: { responses: { 200: { description: 'ok' } } },
  });
  expect(Object.isFrozen(operation.definition.responses)).toBe(true);
  expect(Object.isFrozen(operation.requestMediaTypes)).toBe(true);
  expect(first.resolveOperation(operation)).toBe(entry);
  expect(first.resolveOperation(operation).prepared.validate).toBe(validate);
  expect(prepare).toHaveBeenCalledTimes(2);
  expect(() => second.resolveOperation(operation)).toThrow(TypeError);
  expect(() => first.resolveOperation({ ...operation })).toThrow(TypeError);
});

it('keeps relative references local to their Path Item fields and overrides only matching parameters', async () => {
  const parameter = { name: 'id', in: 'query', schema: { type: 'string' } };
  const pathItem = {
    parameters: [{ $ref: 'id.json' }, { name: 'id', in: 'cookie', schema: { type: 'integer' } }],
    servers: [{ url: '/path' }],
    post: { responses: { default: { $ref: 'response.json' } } },
  };
  const files: Record<string, unknown> = {
    'https://example.org/sub/path.json': pathItem,
    'https://example.org/sub/id.json': parameter,
    'https://example.org/sub/response.json': { description: 'created' },
    'https://example.org/new.json': { ...parameter, required: true },
  };
  const get = {
    operationId: 'list',
    parameters: [{ $ref: 'new.json' }],
    servers: [{ url: '/operation' }],
    responses: { 200: { description: 'ok' } },
  };
  const source = await loadSource(
    { openapi: '3.1.0', info, paths: { '/pets': { $ref: 'sub/path.json', get } } },
    {
      documentUrl: 'https://example.org/api.json',
      readDocument: async (url) => files[url],
    },
  );
  const operations = compileOperations(source, () => undefined);
  const [list, create] = operations.entries;

  parameter.schema.type = 'boolean';
  expect(list?.operation.operationId).toBe('list');
  expect(list?.parameters).toMatchObject([
    { definition: { in: 'query', required: true } },
    { definition: { in: 'cookie' } },
  ]);
  expect(list?.servers).toEqual([{ url: '/operation' }]);
  expect(create?.servers).toEqual([{ url: '/path' }]);
  expect(create?.parameters[0]?.schema).toMatchObject({
    url: 'https://example.org/sub/id.json',
    value: { type: 'string' },
  });
  expect(create?.responses.get('default')?.definition.description).toBe('created');
});

it('preserves shared normalized schemas, media order and resolved response headers', async () => {
  const body = {
    required: true,
    content: {
      'application/json': { schema: { type: 'string', nullable: true } },
      'text/plain': {},
    },
  };
  const requestBody = { $ref: '#/components/requestBodies/input' };
  const responses = { '2XX': { $ref: '#/components/responses/result' } };
  const source = await loadSource({
    openapi: '3.0.3',
    info,
    paths: { '/pets': { post: { requestBody, responses }, put: { requestBody, responses } } },
    components: {
      requestBodies: { input: body },
      headers: { count: { schema: { type: 'integer' } } },
      responses: {
        result: {
          description: 'ok',
          headers: { 'X-Count': { $ref: '#/components/headers/count' } },
          content: { 'text/plain': { schema: { type: 'string' } } },
        },
      },
    },
  });
  const operations = compileOperations(source, () => undefined);
  const [post, put] = operations.entries;
  const response = post?.responses.get('2XX');
  const schema = post?.requestBody?.content.get('application/json')?.schema;

  expect(post?.operation.requestMediaTypes).toEqual(['application/json', 'text/plain']);
  expect(post?.requestBody?.required).toBe(true);
  expect(schema?.value).toEqual({ type: ['string', 'null'] });
  expect(put?.requestBody?.content.get('application/json')?.schema).toBe(schema);
  expect(response?.headers.get('x-count')?.schema?.value).toEqual({ type: 'integer' });
  expect(response?.content.get('text/plain')?.schema?.value).toEqual({ type: 'string' });
});

it('inherits root servers and security while respecting anonymous and empty overrides', async () => {
  const scheme = { type: 'http', scheme: 'bearer' };
  const servers = [{ url: '/api' }];
  const source = await loadSource(
    {
      openapi: '3.1.0',
      servers,
      components: {
        securitySchemes: { key: { $ref: '#/components/securitySchemes/token' }, token: scheme },
      },
      security: [{ key: ['read'] }, {}],
      paths: { '/pets': { get: {}, post: { security: [] } } },
    },
    { validateSpec: false },
  );
  const operations = compileOperations(source, () => undefined);
  const [get, post] = operations.entries;

  scheme.scheme = 'basic';
  servers.length = 0;

  expect(get?.servers).toEqual([{ url: '/api' }]);
  expect(get?.security).toEqual([
    [{ name: 'key', scopes: ['read'], scheme: { type: 'http', scheme: 'bearer' } }],
    [],
  ]);
  expect(post?.security).toEqual([]);
});

it('reports a missing scheme at the requirement that names it', async () => {
  const source = await loadSource(
    {
      openapi: '3.1.0',
      paths: { '/pets': { get: { security: [{ unknown: [] }] } } },
    },
    { validateSpec: false },
  );

  expect(() => compileOperations(source, () => undefined)).toThrow(
    expect.objectContaining({
      code: 'invalid_document',
      pointer: '/paths/~1pets/get/security/0/unknown',
    }),
  );
});

it('reports a document value that cannot be copied as a document error', async () => {
  const source = await loadSource(
    {
      openapi: '3.1.0',
      paths: { '/pets': { get: { 'x-handler': () => 'pets', responses: {} } } },
    },
    { validateSpec: false },
  );

  expect(() => compileOperations(source, () => undefined)).toThrow(
    expect.objectContaining({ code: 'invalid_document', url: source.rootUrl }),
  );
});

it.each(['3.0.3', '3.1.0'])('applies OpenAPI defaults to %s declarations', async (openapi) => {
  const schema = { type: 'array', items: { type: 'string' } };
  const parameters = [
    { name: 'id', in: 'path', required: true, schema },
    { name: 'X-Tags', in: 'header', schema },
    { name: 'tags', in: 'query', schema },
    { name: 'piped', in: 'query', style: 'pipeDelimited', schema },
    { name: 'joined', in: 'query', explode: false, allowReserved: true, schema },
    { name: 'seen', in: 'cookie', required: true, schema },
  ];
  const responses = { 200: { description: 'ok', headers: { 'X-Total': { schema } } } };
  const source = await loadSource({
    openapi,
    info,
    paths: { '/pets/{id}': { get: { parameters, responses, security: [{ key: [] }] } } },
    components: {
      securitySchemes: { key: { type: 'apiKey', in: 'header', name: 'X-Key' } },
    },
  });
  const { entries } = compileOperations(source, () => undefined);
  const [get] = entries;

  const simple = { style: 'simple', explode: false };
  const form = { style: 'form', explode: true };
  expect(get?.parameters).toMatchObject([
    { location: 'path', name: 'id', required: true, ...simple },
    { location: 'header', name: 'x-tags', required: false, ...simple },
    { location: 'query', name: 'tags', required: false, allowReserved: false, ...form },
    { location: 'query', name: 'piped', style: 'pipeDelimited', explode: false },
    { location: 'query', name: 'joined', style: 'form', explode: false, allowReserved: true },
    { location: 'cookie', name: 'seen', required: true, ...form },
  ]);
  expect(get?.parameters[1]?.definition).toEqual(parameters[1]);
  expect(get?.responses.get('200')?.headers.get('x-total')).toMatchObject({
    location: 'header',
    name: 'x-total',
    ...simple,
  });
  expect(get?.security).toMatchObject([[{ apiKey: { location: 'header', name: 'x-key' } }]]);
});
