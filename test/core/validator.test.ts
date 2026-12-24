import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it, vi } from 'vitest';

import { createValidator } from '../../src/index.ts';

const operation = {
  operationId: 'savePet',
  parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
  requestBody: {
    required: true,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
  },
  responses: { 201: { description: 'Created' } },
};
const spec = {
  openapi: '3.1.0',
  info: { title: 'Pets', version: '1' },
  servers: [{ url: '/v1' }],
  paths: { '/pets/{id}': { post: operation } },
  components: {
    schemas: {
      Pet: {
        type: 'object',
        required: ['name'],
        properties: { name: { type: 'string' }, count: { type: 'integer', default: 1 } },
      },
    },
  },
};
const request = {
  method: 'post',
  path: '/v1/pets/%32',
  headers: { 'Content-Type': 'Application/JSON; charset=utf-8' },
  body: Object.freeze({ name: 'Pip' }),
};

function withContent(content: Record<string, unknown>) {
  const post = { ...operation, requestBody: { content } };
  return { ...spec, paths: { '/pets/{id}': { post } } };
}

describe('createValidator', () => {
  it('reuses compiled checks and operation metadata while returning independent copies', async () => {
    using compile = vi.spyOn(Ajv2020.prototype, 'compile');
    const validator = await createValidator(spec);
    const count = compile.mock.calls.length;
    expect(count).toBeGreaterThan(0);
    const match = validator.match(request.method, request.path);
    expect(match).toMatchObject({ kind: 'matched', pathParams: { id: '2' }, basePath: '/v1' });
    if (match.kind !== 'matched') {
      throw new Error('Expected a match');
    }

    const pending = Array.from({ length: 3 }, () => validator.validateRequest(request));
    const results = await Promise.all(pending);
    for (const result of results) {
      if (result.kind !== 'valid') {
        throw new Error('Expected a valid request');
      }
      expect(result.operation).toBe(match.operation);
      expect(result.operation.operationId).toBe('savePet');
      expect(result.values.path).toEqual({ id: 2 });
      expect(result.values.body).toEqual({ name: 'Pip', count: 1 });
      expect(result.values.body).not.toBe(request.body);
      expect(result.values.headers).toEqual({ 'content-type': 'Application/JSON; charset=utf-8' });
    }
    expect(compile).toHaveBeenCalledTimes(count);
    expect(() => validator.validateResponse(match.operation, { status: 201 })).toThrow(TypeError);
  });

  it('isolates concurrent validators with different body coercion settings', async () => {
    const [strict, coercing] = await Promise.all([
      createValidator(spec),
      createValidator(spec, { validateRequests: { coerceBody: true } }),
    ]);
    const input = { ...request, body: { name: 'Pip', count: '3' } };
    const [invalid, valid] = await Promise.all([
      strict.validateRequest(input),
      coercing.validateRequest(input),
    ]);

    expect(invalid).toMatchObject({
      kind: 'invalid',
      operation: { operationId: 'savePet' },
      error: { status: 400, issues: [{ in: 'body', path: '/count', code: 'type' }] },
    });
    expect(valid).toMatchObject({ kind: 'valid', values: { body: { count: 3 } } });
    expect(input.body.count).toBe('3');
  });

  it('reports routing, path, media and body errors with public pointers', async () => {
    const validator = await createValidator(spec);
    const cases = [
      [{ path: '/v1/pets/%' }, 400, 'path', '', 'malformed_uri'],
      [{ path: '/v1/missing' }, 404, 'path', '', 'not_found'],
      [{ method: 'get' }, 405, 'method', '', 'method_not_allowed'],
      [{ path: '/v1/pets/0' }, 400, 'path', '/id', 'minimum'],
      [{ headers: {} }, 415, 'header', '/content-type', 'unsupported_media_type'],
      [{ body: undefined }, 400, 'body', '', 'required'],
      [{ body: null }, 400, 'body', '', 'type'],
      [{ body: {} }, 400, 'body', '/name', 'required'],
      [{ query: 'a%2Fb=2' }, 400, 'query', '/a~1b', 'unknown_parameter'],
    ] as const;
    const checks = cases.map(async ([changes, status, location, path, code]) => {
      const result = await validator.validateRequest({ ...request, ...changes });
      expect(result).toMatchObject({
        kind: 'invalid',
        error: { status, issues: [{ in: location, path, code }] },
      });
    });
    await Promise.all(checks);
    expect(validator.match('GET', request.path)).toEqual({
      kind: 'method_not_allowed',
      allow: ['POST'],
    });
    expect(validator.match('POST', '/v1/missing')).toEqual({ kind: 'not_found' });
    expect(validator.match('POST', '/v1/%')).toMatchObject({ kind: 'malformed_path' });
  });

  it('collects path, distinct query and body issues when collectAllIssues is enabled', async () => {
    const validator = await createValidator(spec, { validateRequests: { collectAllIssues: true } });
    const result = await validator.validateRequest({
      ...request,
      path: '/v1/pets/0',
      query: 'a=1&a=2&b=3',
      body: { count: false },
    });

    expect(result).toMatchObject({
      kind: 'invalid',
      error: {
        status: 400,
        issues: [
          { in: 'path', path: '/id', code: 'minimum' },
          { in: 'query', path: '/a', code: 'unknown_parameter' },
          { in: 'query', path: '/b', code: 'unknown_parameter' },
          { in: 'body', path: '/name', code: 'required' },
          { in: 'body', path: '/count', code: 'type' },
        ],
      },
    });
  });

  it('matches concrete JSON media types regardless of case', async () => {
    const source = withContent({ 'application/vnd.pet+json': {} });
    const validator = await createValidator(source);
    const headers = { 'Content-Type': 'Application/Vnd.Pet+JSON' };
    const result = await validator.validateRequest({ ...request, headers });
    expect(result.kind).toBe('valid');
  });

  it('keeps validating against the document as it was at startup', async () => {
    const kind = { const: { id: 1 } };
    const size = { enum: [{ id: 1 }] };
    const schema = { type: 'object', properties: { kind, size } };
    const source = withContent({ 'application/json': { schema } });
    const validator = await createValidator(source, {
      validateRequests: { collectAllIssues: true },
    });
    kind.const.id = 2;
    size.enum[0] = { id: 2 };

    const result = await validator.validateRequest({
      ...request,
      body: { kind: { id: 2 }, size: { id: 2 } },
    });

    expect(result).toMatchObject({
      kind: 'invalid',
      error: {
        issues: [
          { in: 'body', path: '/kind', code: 'const' },
          { in: 'body', path: '/size', code: 'enum' },
        ],
      },
    });
  });

  it('reports a lone surrogate in a property name as a document error', async () => {
    const schema = { type: 'object', properties: { '\ud800': { type: 'string' } } };
    const source = withContent({ 'application/json': { schema } });

    await expect(createValidator(source, { validateRequests: false })).resolves.toBeDefined();
    await expect(createValidator(source)).rejects.toMatchObject({
      code: 'schema_compilation_failed',
      pointer: '/paths/~1pets~1{id}/post/requestBody/content/application~1json/schema',
    });
  });

  it('ignores a charset parameter on a declared JSON media type', async () => {
    const validator = await createValidator(withContent({ 'application/json; charset=UTF-8': {} }));
    const bare = { ...request, headers: { 'Content-Type': 'application/json' } };
    const withCharset = {
      ...request,
      headers: { 'Content-Type': 'application/json;charset=utf-8' },
    };

    const bareResult = await validator.validateRequest(bare);
    const charsetResult = await validator.validateRequest(withCharset);

    expect(bareResult.kind).toBe('valid');
    expect(charsetResult.kind).toBe('valid');
  });

  // RFC 9110 section 5.6.6 allows empty parameters: *( OWS ";" OWS [ parameter ] ).
  it.for([
    'application/json;',
    'application/json ; ',
    'application/json; version=1;',
    'application/json;; ;version=1',
  ])('ignores empty parameters in Content-Type %j', async (type) => {
    const validator = await createValidator(withContent({ 'application/json': {} }));
    const headers = { 'Content-Type': type };

    const result = await validator.validateRequest({ ...request, headers });

    expect(result.kind).toBe('valid');
  });

  it('matches a declared parameter after an empty one', async () => {
    const content = { 'application/json': {}, 'application/json; version=2': { schema: false } };
    const validator = await createValidator(withContent(content));
    const headers = { 'Content-Type': 'application/json;; version=2;' };

    const result = await validator.validateRequest({ ...request, headers });

    expect(result).toMatchObject({ kind: 'invalid', error: { status: 400 } });
  });

  it.for([
    'application/json; version',
    'application/json; version=',
    'application/json;; version=1 version=2',
    'application/json;; version=1;; version=1',
    'application/json;, text/plain',
  ])('rejects malformed parameters in Content-Type %j', async (type) => {
    const validator = await createValidator(withContent({ 'application/json': {} }));
    const headers = { 'Content-Type': type };

    const result = await validator.validateRequest({ ...request, headers });

    expect(result).toMatchObject({
      kind: 'invalid',
      error: { status: 415, issues: [{ code: 'unsupported_media_type' }] },
    });
  });

  it.for<Record<string, unknown>>([
    { 'application/json; version': {} },
    { 'application/json; version=1; VERSION=2': {} },
    { 'application/json; a=1; b=2': {}, 'Application/JSON;b="2";A=1': {} },
    { 'application/json': {}, 'application/json;charset=utf-8': {} },
  ])('rejects invalid and duplicate media declarations (%j)', async (content) => {
    await expect(createValidator(withContent(content))).rejects.toThrow(TypeError);
  });

  it('rejects partial wildcard and duplicate JSON media declarations at startup', async () => {
    const wildcard = withContent({ 'application/*+json': {} });
    const duplicate = withContent({ 'application/json': {}, 'Application/JSON': {} });
    await expect(createValidator(wildcard)).rejects.toThrow(TypeError);
    await expect(createValidator(duplicate)).rejects.toThrow(TypeError);
  });

  it.for<unknown>([
    { type: 'array', items: { type: 'integer' } },
    { $ref: '#/components/schemas/Ids' },
    { allOf: [{ minLength: 1 }, { $ref: '#/components/schemas/Ids' }] },
  ])('validates array path parameters (%j)', async (schema) => {
    const parameters = [{ name: 'id', in: 'path', required: true, schema }];
    const post = { ...operation, parameters };
    const schemas = {
      ...spec.components.schemas,
      Ids: { type: 'array', items: { type: 'integer' } },
    };
    const source = { ...spec, paths: { '/pets/{id}': { post } }, components: { schemas } };

    const validator = await createValidator(source);
    const result = await validator.validateRequest({ ...request, path: '/v1/pets/2,3' });

    expect(result).toMatchObject({ kind: 'valid', values: { path: { id: [2, 3] } } });
  });

  it('accepts a path parameter that refers to a scalar schema', async () => {
    const parameters = [
      { name: 'id', in: 'path', required: true, schema: { $ref: '#/components/schemas/Id' } },
    ];
    const post = { ...operation, parameters };
    const schemas = { ...spec.components.schemas, Id: { type: 'integer' } };
    const source = { ...spec, paths: { '/pets/{id}': { post } }, components: { schemas } };
    const validator = await createValidator(source);

    const result = await validator.validateRequest(request);

    expect(result).toMatchObject({ kind: 'valid', values: { path: { id: 2 } } });
  });

  it('keeps routing active when request validation is disabled', async () => {
    const validator = await createValidator(spec, {
      validateRequests: false,
      ignoreUndocumented: true,
    });
    const result = await validator.validateRequest({ method: 'POST', path: '/v1/pets/x' });
    expect(result).toMatchObject({ kind: 'unchecked', basePath: '/v1' });
    expect(validator.match('GET', request.path)).toEqual({
      kind: 'skipped',
      reason: 'undocumented',
    });
  });

  it('loads external 3.0 schemas once and applies nullable to parsed JSON', async () => {
    const readDocument = vi.fn<(url: string) => Promise<unknown>>(async () => ({
      type: 'string',
      nullable: true,
    }));
    const source = {
      ...spec,
      openapi: '3.0.4',
      components: { schemas: { Pet: { $ref: './pet.json' } } },
    };
    const validator = await createValidator(source, {
      documentUrl: 'file:///api/openapi.yaml',
      readDocument,
    });

    const valid = await validator.validateRequest({ ...request, body: null });
    const invalid = await validator.validateRequest(request);

    expect(valid).toMatchObject({ kind: 'valid', values: { body: null } });
    expect(invalid).toMatchObject({
      kind: 'invalid',
      error: { issues: [{ in: 'body', path: '', code: 'type' }] },
    });
    expect(readDocument.mock.calls).toEqual([['file:///api/pet.json']]);
  });

  it.each([
    'https://spec.openapis.org/oas/3.1/dialect/base',
    'https://json-schema.org/draft/2020-12/schema',
  ])('compiles an external schema file that declares %s', async (dialect) => {
    const readDocument = async () => ({ $schema: dialect, type: 'object', required: ['name'] });
    const source = { ...spec, components: { schemas: { Pet: { $ref: './pet.json' } } } };
    const validator = await createValidator(source, {
      documentUrl: 'file:///api/openapi.json',
      readDocument,
    });

    const result = await validator.validateRequest({ ...request, body: {} });

    expect(result).toMatchObject({
      kind: 'invalid',
      error: { issues: [{ in: 'body', path: '/name', code: 'required' }] },
    });
  });

  it('checks protected operations even when parameter and body checks are off', async () => {
    const secured = {
      ...spec,
      security: [{ token: [] }],
      components: {
        ...spec.components,
        securitySchemes: { token: { type: 'http', scheme: 'bearer' } },
      },
    };

    const protectedValidator = await createValidator(secured, { validateRequests: false });
    const rejected = await protectedValidator.validateRequest(request);
    expect(rejected).toMatchObject({
      kind: 'invalid',
      error: {
        status: 401,
        issues: [{ in: 'header', path: '/authorization', code: 'unauthorized' }],
      },
    });
    const validator = await createValidator(secured, { validateSecurity: false });
    const result = await validator.validateRequest(request);
    expect(result.kind).toBe('valid');
  });

  it.for<unknown>([
    null,
    [],
    'invalid',
    { requests: true },
    { responses: true },
    { security: true },
    { baseUrl: 'https://example.org/spec' },
    { formats: {} },
    { validateRequests: { allErrors: true } },
    { validateResponses: { allErrors: true } },
    { validateRequests: { removeAdditional: true } },
    { validateResponses: { removeAdditional: true } },
    { serDes: [] },
    { inheritMaps: true },
    { constructor: false },
    { validateSpec: 0 },
    { documentUrl: 1 },
    { readDocument: 'file' },
    { ignorePaths: '/pets' },
    { ignoreUndocumented: 'false' },
    { caseSensitivePaths: 1 },
    { strictTrailingSlash: null },
    { wildcardPaths: 'yes' },
    { validateFormats: 'strict' },
    { customFormats: [] },
    { customFormats: { broken: async () => false } },
    { customFormats: { broken: { type: 'number', validate: async () => false } } },
    { customFormats: { broken: null } },
    { customFormats: { broken: { type: 'integer', validate: () => true } } },
    { validateResponses: null },
    { validateResponses: { collectAllIssues: 1 } },
    { validateSecurity: { handlers: { token: false } } },
    { validateSecurity: 'false' },
    { validateRequests: null },
    { validateRequests: [] },
    { validateRequests: { coerceBody: 'invalid' } },
    { validateRequests: { removeAdditionalProperties: 'invalid' } },
    { validateRequests: { collectAllIssues: 1 } },
    { validateRequests: { allowUnknownQueryParameters: 'false' } },
    { validateRequests: { coerceTypes: true } },
  ])(
    'rejects invalid JavaScript options before loading the document (%j)',
    async (options: unknown) => {
      // @ts-expect-error JavaScript callers can bypass the public option types.
      const result = createValidator({ openapi: 'invalid' }, options);
      await expect(result).rejects.toThrow(TypeError);
    },
  );

  it('accepts supported non-boolean request settings without mutating options', async () => {
    const validateRequests = Object.freeze({
      coerceBody: 'array',
      removeAdditionalProperties: 'failing',
    });
    const options = Object.freeze({
      validateRequests,
      validateFormats: 'full',
      validateResponses: false,
    });
    const validator = await createValidator(spec, options);
    const result = await validator.validateRequest({ ...request, body: { name: ['Pip'] } });

    expect(result).toMatchObject({ kind: 'valid', values: { body: { name: 'Pip' } } });
  });

  it('rejects invalid documents at startup', async () => {
    await expect(createValidator({ openapi: '3.1.0' })).rejects.toMatchObject({
      code: 'invalid_document',
    });
  });
});

it('converts both single and repeated form query values to declared arrays', async () => {
  const schema = { type: 'array', items: { type: 'integer' } };
  const parameter = { in: 'query', name: 'ids', schema };
  const post = { ...operation, parameters: [...operation.parameters, parameter] };
  const validator = await createValidator({ ...spec, paths: { '/pets/{id}': { post } } });

  const single = await validator.validateRequest({ ...request, query: 'ids=2' });
  const repeated = await validator.validateRequest({ ...request, query: 'ids=2&ids=3' });

  expect(single).toMatchObject({ kind: 'valid', values: { query: { ids: [2] } } });
  expect(repeated).toMatchObject({ kind: 'valid', values: { query: { ids: [2, 3] } } });
});
