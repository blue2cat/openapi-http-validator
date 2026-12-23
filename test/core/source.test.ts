import { describe, expect, it } from 'vitest';

import { loadSource } from '../../src/core/documents/source.ts';
import { deepFreeze } from '../parity/helpers.ts';

const documentUrl = 'https://example.org/api.yaml';
const info = { title: 'API', version: '1' };
const root = { openapi: '3.1.0', info, paths: {} };
const draft = 'https://json-schema.org/draft/2020-12/schema';

function withSchema(schema: unknown, openapi = '3.1.0') {
  return deepFreeze({ ...root, openapi, components: { schemas: { Unused: schema } } });
}

it('resolves escaped references to normalized entries and keeps other children nested', async () => {
  const spec = withSchema(
    {
      properties: {
        'a/b~': { type: 'integer', nullable: true },
        alias: { $ref: '#/components/schemas/Unused/properties/a~1b~0' },
      },
    },
    '3.0.3',
  );
  const source = await loadSource(spec, { documentUrl });
  const alias = { url: documentUrl, pointer: '/components/schemas/Unused/properties/alias' };
  const target = { url: documentUrl, pointer: '/components/schemas/Unused/properties/a~1b~0' };

  const resolved = source.schemas.resolveTarget(alias);
  const position = source.schemas.entryPosition(target);

  expect(source.schemas.lookup(alias)).toBeDefined();
  expect(source.schemas.entryPosition(alias)).toBeUndefined();
  expect(resolved?.value).toEqual({ type: ['integer', 'null'] });
  expect(resolved).toBe(source.schemas.lookup(target));
  expect.assert(position !== undefined);
  expect(resolved).toBe(source.schemaEntries[position]);
});

describe('source validation', () => {
  it.each(['3.0.4', '3.1.1'])('accepts a %s document without changing it', async (openapi) => {
    const spec = withSchema({ type: 'string', example: { $schema: 'literal' } }, openapi);

    const documents = await loadSource(spec, { documentUrl });

    expect(documents.sources.get(documentUrl)).toBe(spec);
  });

  it('checks 3.0 bounds before a conversion could make them valid', async () => {
    const schema = { type: 'integer', exclusiveMinimum: 3 };
    const spec = withSchema(schema, '3.0.3');

    await expect(loadSource(spec, { documentUrl })).rejects.toMatchObject({
      code: 'invalid_document',
      url: documentUrl,
      pointer: '/components/schemas/Unused/exclusiveMinimum',
    });
  });

  it('accepts a numeric exclusiveMinimum in 3.1', async () => {
    const spec = withSchema({ type: 'integer', exclusiveMinimum: 3 });

    await expect(loadSource(spec)).resolves.toBeDefined();
  });

  it('checks unused 3.1 Schema Objects beyond the document schema', async () => {
    const spec = withSchema({ properties: { 'a/b~': { type: 'bad' } } });

    await expect(loadSource(spec)).rejects.toMatchObject({
      code: 'invalid_schema',
      pointer: '/components/schemas/Unused/properties/a~1b~0/type',
    });
  });

  it('applies the OpenAPI vocabulary only in the OpenAPI dialect', async () => {
    const spec = withSchema({ discriminator: {} });

    await expect(loadSource(spec)).rejects.toMatchObject({
      code: 'invalid_schema',
      pointer: '/components/schemas/Unused/discriminator/propertyName',
    });
  });

  it('allows a document to select plain draft 2020-12', async () => {
    const spec = withSchema({ discriminator: {} });

    await expect(loadSource({ ...spec, jsonSchemaDialect: draft })).resolves.toBeDefined();
  });

  it('inherits the schema dialect in nested schemas', async () => {
    const spec = withSchema({ $schema: draft, items: { discriminator: {} } });

    await expect(loadSource(spec)).resolves.toBeDefined();
  });

  it('treats an empty fragment in a dialect URI as the same dialect', async () => {
    const nested = withSchema({ $schema: draft + '#', items: { discriminator: {} } });
    const document = { ...withSchema({ discriminator: {} }), jsonSchemaDialect: draft + '#' };

    await expect(loadSource(nested)).resolves.toBeDefined();
    await expect(loadSource(document)).resolves.toBeDefined();
  });

  it.each([
    { spec: { openapi: '3.2.0' }, code: 'unsupported_version', pointer: '/openapi' },
    { spec: { openapi: '3.1.no' }, code: 'unsupported_version', pointer: '/openapi' },
    {
      spec: { ...root, jsonSchemaDialect: 'custom' },
      code: 'unsupported_dialect',
      pointer: '/jsonSchemaDialect',
    },
    {
      spec: withSchema({ items: { $schema: 'custom' } }),
      code: 'unsupported_dialect',
      pointer: '/components/schemas/Unused/items/$schema',
    },
  ])('rejects $pointer even without optional checks', async ({ spec, code, pointer }) => {
    await expect(loadSource(spec, { documentUrl, validateSpec: false })).rejects.toMatchObject({
      code,
      url: documentUrl,
      pointer,
    });
  });

  it('skips document checks when validateSpec is false', async () => {
    await expect(loadSource({ openapi: '3.1.0' }, { validateSpec: false })).resolves.toBeDefined();
  });

  it('reports pattern compilation errors even when validateSpec is false', async () => {
    const spec = withSchema({ pattern: '[' });

    const result = loadSource(spec, { validateSpec: false });

    await expect(result).rejects.toMatchObject({
      code: 'schema_compilation_failed',
      pointer: '/components/schemas/Unused/pattern',
    });
    await expect(result).rejects.toHaveProperty('cause', expect.any(SyntaxError));
  });

  it('reports the original document before loading external references', async () => {
    const spec = { openapi: '3.1.0', components: { schemas: { A: { $ref: 'missing.yaml' } } } };

    await expect(loadSource(spec, { documentUrl })).rejects.toMatchObject({
      code: 'invalid_document',
      pointer: '/info',
    });
  });

  it.each(['3.0.3', '3.1.0'])(
    'checks a referenced parameter in a partial file under %s',
    async (openapi) => {
      const parameters = { Id: { $ref: 'params.yaml#/Id' } };
      const spec = { ...root, openapi, components: { parameters } };
      const parameter = { name: 'id', in: 'query', schema: { type: 'integer' } };
      const readDocument = async () => ({ Id: parameter, unrelated: 123 });

      await expect(loadSource(spec, { documentUrl, readDocument })).resolves.toBeDefined();

      const invalid = async () => ({ Id: { ...parameter, name: 42 } });

      await expect(loadSource(spec, { documentUrl, readDocument: invalid })).rejects.toMatchObject({
        code: 'invalid_document',
        url: 'https://example.org/params.yaml',
        pointer: '/Id/name',
      });
    },
  );

  it('checks unused schemas in a referenced OpenAPI document', async () => {
    const spec = withSchema({ $ref: 'api-2.yaml#/components/schemas/Used' });
    const schemas = { Used: true, Unused: { type: 'invalid' } };
    const readDocument = async () => ({
      ...root,
      jsonSchemaDialect: 'https://spec.openapis.org/oas/3.1/dialect/2024-11-10',
      components: { schemas },
    });

    await expect(loadSource(spec, { documentUrl, readDocument })).rejects.toMatchObject({
      code: 'invalid_schema',
      url: 'https://example.org/api-2.yaml',
      pointer: '/components/schemas/Unused/type',
    });
  });

  it('preserves read failures with the external source location', async () => {
    const spec = withSchema({ $ref: 'missing.yaml' });
    const cause = new Error();
    const readDocument = () => Promise.reject(cause);

    await expect(
      loadSource(spec, { documentUrl, readDocument, validateSpec: false }),
    ).rejects.toMatchObject({
      code: 'read_failed',
      url: 'https://example.org/missing.yaml',
      pointer: '',
      cause,
    });
  });

  it('reports a standalone schema at its own URL', async () => {
    const spec = withSchema({ $ref: 'model.yaml' });
    const invalid = { type: 'unknown' };
    const readDocument = async () => invalid;

    await expect(loadSource(spec, { documentUrl, readDocument })).rejects.toMatchObject({
      code: 'invalid_schema',
      url: 'https://example.org/model.yaml',
      pointer: '/type',
    });
  });

  it('keeps the unexpanded source when compatibility is enabled', async () => {
    const spec = withSchema({ type: 'integer' });
    const original = { ...root, components: { schemas: { $ref: 'models.yaml' } } };
    const readDocument = async () => spec.components.schemas;

    const documents = await loadSource(original, {
      documentUrl,
      readDocument,
      inheritMaps: true,
      validateSpec: false,
    });

    expect(documents.sources.get(documentUrl)).toBe(original);
    expect(documents.byUrl.get(documentUrl)).not.toBe(original);
  });
});

it.each([true, false])(
  'rejects dereferenced cycles before traversal with validateSpec=%s',
  async (validateSpec) => {
    const properties: Record<string, unknown> = {};
    const node = { type: 'object', properties };
    properties.next = node;
    const spec = { ...root, components: { schemas: { Node: node } } };

    await expect(loadSource(spec, { validateSpec })).rejects.toMatchObject({
      code: 'invalid_document',
      pointer: '/components/schemas/Node/properties/next',
    });
  },
);

it('reports a deep cycle without exhausting the call stack', async () => {
  const cycle: unknown[] = [];
  let nested = cycle;
  for (let depth = 0; depth < 10000; depth++) {
    nested = [nested];
  }
  cycle.push(nested);

  await expect(loadSource({ ...root, 'x-data': nested })).rejects.toMatchObject({
    code: 'invalid_document',
  });
});

describe('references to templated paths', () => {
  const responses = { 200: { description: 'OK' } };
  const target = { get: { responses } };

  it.each(['3.0.4', '3.1.1'])('accepts unescaped braces in %s references', async (openapi) => {
    const pointer = '#/paths/~1pets~1{id}';
    const response = { $ref: `${pointer}/get/responses/200` };
    const paths = {
      '/pets/{id}': target,
      '/animals/{id}': { $ref: pointer },
      '/cats/{id}': { get: { responses: { 200: response } } },
    };

    await expect(loadSource({ ...root, openapi, paths })).resolves.toBeDefined();
  });

  it.each(['#/paths/~1a b', 'other{id}.yaml#/paths/~1pets'])(
    'still rejects the malformed reference %s',
    async ($ref) => {
      const spec = { ...root, paths: { '/pets': { $ref } } };

      await expect(loadSource(spec, { documentUrl })).rejects.toMatchObject({
        code: 'invalid_document',
        pointer: '/paths/~1pets/$ref',
      });
    },
  );
});

function readFragment(openapi: string, schema: unknown) {
  const parameters = [{ in: 'query', name: 'limit', schema }];
  const get = { parameters, responses: { 200: { description: 'OK' } } };
  const fragment = { openapi, paths: { '/pets': { get } } };
  return async () => fragment;
}

describe('referenced files that declare a version', () => {
  const paths = { '/pets': { $ref: 'pets.yaml#/paths/~1pets' } };

  it.each(['3.0.4', '3.1.1'])('accepts a %s fragment without info', async (openapi) => {
    const readDocument = readFragment(openapi, { type: 'integer' });

    await expect(
      loadSource({ ...root, paths }, { documentUrl, readDocument }),
    ).resolves.toBeDefined();
  });

  it.each(['3.0.4', '3.1.1'])('still checks the used parts of a %s fragment', async (openapi) => {
    const readDocument = readFragment(openapi, { type: 'number', minLength: 'invalid' });

    await expect(
      loadSource({ ...root, paths }, { documentUrl, readDocument }),
    ).rejects.toMatchObject({
      url: 'https://example.org/pets.yaml',
      pointer: '/paths/~1pets/get/parameters/0/schema/minLength',
    });
  });

  it('still requires info in the root document', async () => {
    await expect(loadSource({ openapi: '3.1.0', paths: {} })).rejects.toMatchObject({
      code: 'invalid_document',
      pointer: '/info',
    });
  });
});
