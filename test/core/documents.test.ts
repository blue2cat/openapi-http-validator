import { describe, expect, it } from 'vitest';

import { loadExpressDocuments } from '../../src/adapters/express/documents.ts';
import { loadDocuments } from '../../src/core/documents/load.ts';
import type { Located } from '../../src/core/documents/location.ts';
import { resolveReference } from '../../src/core/documents/references.ts';
import type { Documents } from '../../src/core/documents/types.ts';
import { ROOT_URN } from '../../src/core/documents/uris.ts';
import { evaluatePointer } from '../../src/core/json-pointer.ts';
import { deepFreeze, fixtureUrl, loadDocument } from '../parity/helpers.ts';

const base = 'https://example.com/api/openapi.yaml';

function spec(fields: Record<string, unknown>): unknown {
  return deepFreeze({ openapi: '3.1.0', info: { title: 't', version: '1' }, ...fields });
}

function reader(files: Record<string, unknown>): {
  calls: string[];
  readDocument: (url: string) => Promise<unknown>;
} {
  const calls: string[] = [];
  return {
    calls,
    readDocument: (url) => {
      calls.push(url);
      if (!Object.hasOwn(files, url)) return Promise.reject(new Error(`No file at ${url}`));
      return Promise.resolve(deepFreeze(structuredClone(files[url])));
    },
  };
}

function resolve(documents: Documents, pointer: string, url = documents.rootUrl): Located {
  const value = evaluatePointer(documents.byUrl.get(url), pointer);
  return resolveReference(documents, { url, pointer, value });
}

const pathParameter = (ref: string): unknown => ({
  '/pets/{id}': { get: { parameters: [{ $ref: ref }], responses: {} } },
});

describe('loadDocuments', () => {
  it('never reads references in ignored OpenAPI 3.0 schema siblings', async () => {
    const schemas = {
      A: {
        $ref: '#/components/schemas/B',
        $id: 'ignored/',
        properties: { nested: { $ref: 'broken.yaml' } },
      },
      B: { type: 'object' },
    };
    const root = spec({ openapi: '3.0.3', components: { schemas } });
    const { calls, readDocument } = reader({});

    await loadDocuments(root, { documentUrl: base, readDocument });
    expect(calls).toEqual([]);
  });

  it.each([
    { openapi: '3.0.3', expected: ['https://example.com/api/part.yaml'] },
    {
      openapi: '3.1.0',
      expected: ['https://example.com/api/part.yaml', 'https://example.com/api/nested.yaml'],
    },
  ])(
    'inherits $openapi for schema siblings in external fragments',
    async ({ openapi, expected }) => {
      const root = spec({ openapi, components: { schemas: { A: { $ref: 'part.yaml#/A' } } } });
      const { calls, readDocument } = reader({
        'https://example.com/api/part.yaml': {
          A: { $ref: '#/B', properties: { nested: { $ref: 'nested.yaml' } } },
          B: { type: 'object' },
        },
        'https://example.com/api/nested.yaml': { type: 'string' },
      });

      await loadDocuments(root, { documentUrl: base, readDocument });
      expect(calls).toEqual(expected);
    },
  );

  it('uses the version of an external OpenAPI document for its referenced fragments', async () => {
    const root = spec({ paths: pathParameter('api.yaml#/components/parameters/A') });
    const { calls, readDocument } = reader({
      'https://example.com/api/api.yaml': {
        openapi: '3.0.3',
        components: { parameters: { A: { $ref: 'parameter.yaml' } } },
      },
      'https://example.com/api/parameter.yaml': {
        schema: { $ref: '#/B', items: { $ref: 'broken.yaml' } },
        B: { type: 'string' },
      },
    });

    await loadDocuments(root, { documentUrl: base, readDocument });
    expect(calls).toEqual([
      'https://example.com/api/api.yaml',
      'https://example.com/api/parameter.yaml',
    ]);
  });

  it('reports both sources of a duplicate resolved schema identifier', async () => {
    const schemas = { A: { $id: './pet' }, B: { $id: 'pet' } };
    const root = spec({ components: { schemas } });

    await expect(loadDocuments(root, { documentUrl: base })).rejects.toMatchObject({
      code: 'duplicate_schema_id',
      location: base + '#/components/schemas/B',
      previousLocation: base + '#/components/schemas/A',
    });
  });

  const relativeRef = { $id: 'pet', $defs: { Name: { type: 'string' } }, $ref: '#/$defs/Name' };

  it.each([
    ['missing_base_url', relativeRef, ''],
    [
      'invalid_reference',
      { $id: 'urn:example:pets', properties: { pet: relativeRef } },
      '/properties/pet',
    ],
  ])('reports %s for a relative $ref under an unresolvable $id', async (code, Pet, pointer) => {
    const root = spec({ components: { schemas: { Pet } } });

    await expect(loadDocuments(root)).rejects.toMatchObject({
      code,
      location: `${ROOT_URN}#/components/schemas/Pet${pointer}`,
    });
  });

  it('accepts a relative $id without documentUrl when no relative $ref depends on it', async () => {
    const root = spec({ components: { schemas: { Pet: { $id: 'pet', type: 'object' } } } });

    await expect(loadDocuments(root)).resolves.toMatchObject({ rootUrl: ROOT_URN });
  });

  it('discovers dynamic references once and follows local recursion', async () => {
    const link = { $dynamicRef: 'tree.yaml#node' };
    const root = spec({ components: { schemas: { A: link, B: link } } });
    const { calls, readDocument } = reader({
      'https://example.com/api/tree.yaml': {
        $dynamicAnchor: 'node',
        items: { $dynamicRef: '#node' },
      },
    });

    await expect(loadDocuments(root, { documentUrl: base })).rejects.toMatchObject({
      code: 'missing_reader',
    });
    await loadDocuments(root, { documentUrl: base, readDocument });
    expect(calls).toEqual(['https://example.com/api/tree.yaml']);
  });

  it.each([
    ['3.0.3', 'original'],
    ['3.1.0', 'override'],
  ])('resolves description siblings for %s', async (openapi, description) => {
    const parameters = {
      A: { $ref: '#/components/parameters/B', description: 'override', name: 'ignored' },
      B: { name: 'id', description: 'original' },
    };
    const root = spec({ openapi, components: { parameters } });
    const documents = await loadDocuments(root);
    expect(resolve(documents, '/components/parameters/A').value).toEqual({
      name: 'id',
      description,
    });
  });

  it('adds an optional description but ignores an unsupported parameter summary', async () => {
    const parameters = {
      A: { $ref: '#/components/parameters/B', description: 'outer', summary: 'ignored' },
      B: { $ref: '#/components/parameters/C', description: 'inner' },
      C: { name: 'id', in: 'query' },
    };
    const root = spec({ components: { parameters } });
    const documents = await loadDocuments(root);
    expect(resolve(documents, '/components/parameters/A').value).toEqual({
      name: 'id',
      in: 'query',
      description: 'outer',
    });
  });

  it('keeps a self-contained document as given, under documentUrl without its fragment', async () => {
    const root = spec({
      paths: pathParameter('#/components/parameters/id'),
      components: { parameters: { id: { name: 'id', in: 'path' } } },
    });
    const documents = await loadDocuments(root, { documentUrl: `${base}#top` });
    expect(documents.rootUrl).toBe(base);
    expect([...documents.byUrl]).toEqual([[base, root]]);
    expect(documents.byUrl.get(base)).toBe(root);
  });

  it('uses a URN for the root without documentUrl, where fragment $refs still resolve', async () => {
    const id = { name: 'id', in: 'path', required: true };
    const root = spec({
      paths: pathParameter('#/components/parameters/id'),
      components: { parameters: { id } },
    });
    const documents = await loadDocuments(root);
    expect(documents.rootUrl).toBe(ROOT_URN);
    expect(resolve(documents, '/paths/~1pets~1{id}/get/parameters/0')).toEqual({
      url: ROOT_URN,
      pointer: '/components/parameters/id',
      value: id,
    });
  });

  it('reads each document once, resolving relative $refs against the document that has them', async () => {
    const root = spec({
      paths: {
        '/pets': { $ref: 'paths/pets.yaml#/pets' },
        '/tags': { $ref: './paths/pets.yaml#/tags' },
      },
      components: { schemas: { Pet: { $ref: 'schemas/pet.yaml#/Pet' } } },
    });
    const { calls, readDocument } = reader({
      'https://example.com/api/paths/pets.yaml': {
        pets: { get: { responses: { 200: { $ref: '#/responses/Pets' } } } },
        tags: { get: { responses: {} } },
        responses: {
          Pets: {
            description: 'Pets',
            content: { 'application/json': { schema: { $ref: '../schemas/pet.yaml#/Pet' } } },
          },
        },
      },
      'https://example.com/api/schemas/pet.yaml': {
        Pet: { properties: { tags: { items: { $ref: 'tag.yaml' } } } },
      },
      'https://example.com/api/schemas/tag.yaml': {
        properties: { pet: { $ref: 'pet.yaml#/Pet' } },
      },
    });
    const documents = await loadDocuments(root, { documentUrl: base, readDocument });
    expect(calls.toSorted()).toEqual([
      'https://example.com/api/paths/pets.yaml',
      'https://example.com/api/schemas/pet.yaml',
      'https://example.com/api/schemas/tag.yaml',
    ]);
    expect(resolve(documents, '/paths/~1pets')).toMatchObject({
      url: 'https://example.com/api/paths/pets.yaml',
      pointer: '/pets',
    });
  });

  it('resolves pointers with ~0, ~1 and percent-encoding', async () => {
    const root = spec({
      paths: pathParameter('#/components/parameters/a~1b%20c~0d'),
      components: { parameters: { 'a/b c~d': { name: 'id', in: 'path' } } },
    });
    const documents = await loadDocuments(root, { documentUrl: base });
    expect(resolve(documents, '/paths/~1pets~1{id}/get/parameters/0').pointer).toBe(
      '/components/parameters/a~1b c~0d',
    );
  });

  it('follows a chain of references to the object at its end', async () => {
    const root = spec({
      paths: pathParameter('#/components/parameters/a'),
      components: {
        parameters: { a: { $ref: '#/components/parameters/b' }, b: { name: 'id', in: 'path' } },
      },
    });
    const documents = await loadDocuments(root, { documentUrl: base });
    expect(resolve(documents, '/paths/~1pets~1{id}/get/parameters/0').pointer).toBe(
      '/components/parameters/b',
    );
  });

  it.each(['#/missing', 'unloaded.yaml'])('rejects %s after loading has finished', async (ref) => {
    const documents = await loadDocuments(spec({}), { documentUrl: base });
    const at = { url: base, pointer: '/param', value: { $ref: ref } };
    expect(() => resolveReference(documents, at)).toThrow(
      expect.objectContaining({ code: 'unresolved_reference', location: `${base}#/param` }),
    );
  });

  it('accepts recursive schemas, within and across documents', async () => {
    const root = spec({
      components: {
        schemas: {
          Node: { properties: { next: { $ref: '#/components/schemas/Node' } } },
          Remote: { $ref: 'tree.yaml' },
        },
      },
    });
    const { readDocument } = reader({
      'https://example.com/api/tree.yaml': {
        items: { $ref: 'openapi.yaml#/components/schemas/Remote' },
      },
    });
    await expect(loadDocuments(root, { documentUrl: base, readDocument })).resolves.toBeDefined();
  });

  it('rejects a cycle of references', async () => {
    const root = spec({
      paths: pathParameter('#/components/parameters/a'),
      components: {
        parameters: {
          a: { $ref: '#/components/parameters/b' },
          b: { $ref: '#/components/parameters/a' },
        },
      },
    });
    await expect(loadDocuments(root, { documentUrl: base })).rejects.toMatchObject({
      code: 'reference_cycle',
    });
  });

  it('rejects a $ref that names nothing, pointing at the $ref', async () => {
    const parameter = spec({ paths: pathParameter('#/components/parameters/missing') });
    await expect(loadDocuments(parameter, { documentUrl: base })).rejects.toMatchObject({
      code: 'unresolved_reference',
      location: `${base}#/paths/~1pets~1%7Bid%7D/get/parameters/0`,
    });
    const schema = spec({ components: { schemas: { A: { $ref: '#/components/schemas/B' } } } });
    await expect(loadDocuments(schema, { documentUrl: base })).rejects.toMatchObject({
      code: 'unresolved_reference',
      location: `${base}#/components/schemas/A`,
    });
  });

  it("doesn't follow $refs in literal values, extensions or unknown fields", async () => {
    const nowhere = { $ref: 'nowhere.yaml' };
    const root = spec({
      'x-extension': nowhere,
      paths: {
        'x-extension': nowhere,
        '/pets': {
          post: {
            requestBody: {
              content: {
                'application/json': {
                  example: nowhere,
                  examples: { a: nowhere, b: { value: nowhere } },
                  schema: {
                    default: nowhere,
                    enum: [nowhere],
                    const: nowhere,
                    example: nowhere,
                    examples: [nowhere],
                    'x-extension': nowhere,
                    // Under `properties`, `example` is a property name and its value is a schema.
                    properties: { example: { $ref: 'needed.yaml' } },
                  },
                },
              },
            },
            responses: { 'x-extension': nowhere },
          },
        },
      },
      components: { examples: { a: nowhere }, links: { a: nowhere } },
    });
    const { calls, readDocument } = reader({ 'https://example.com/api/needed.yaml': {} });
    await loadDocuments(root, { documentUrl: base, readDocument });
    expect(calls).toEqual(['https://example.com/api/needed.yaml']);
  });

  it.each([
    ['#/missing', 'invalid local pointer'],
    ['#missing', 'missing local anchor'],
    ['other.json#/missing', 'missing external pointer'],
  ])('checks %s under a schema $id (%s)', async (ref) => {
    const schema = { $id: 'embedded.json', $ref: ref };
    const root = spec({ components: { schemas: { A: schema } } });
    const { readDocument } = reader({ 'https://example.com/api/other.json': {} });
    await expect(loadDocuments(root, { documentUrl: base, readDocument })).rejects.toMatchObject({
      code: 'unresolved_reference',
      location: `${base}#/components/schemas/A`,
    });
  });

  it('resolves pointers and anchors relative to an embedded schema declared later', async () => {
    const schemas = {
      ByPointer: { $ref: 'pet.json#/$defs/Name' },
      ByAnchor: { $ref: 'pet.json#Name' },
      Pet: { $id: 'pet.json', $defs: { Name: { $anchor: 'Name', type: 'string' } } },
    };
    await expect(
      loadDocuments(spec({ components: { schemas } }), { documentUrl: base }),
    ).resolves.toBeDefined();
  });

  it('checks locally referenced schemas for embedded IDs before reading externally', async () => {
    const root = spec({
      components: { schemas: { A: { $ref: 'pet.json#Name' }, B: { $ref: '#/shared' } } },
      shared: { $id: 'pet.json', $defs: { Name: { $anchor: 'Name' } } },
    });
    const { calls, readDocument } = reader({});
    await loadDocuments(root, { documentUrl: base, readDocument });
    expect(calls).toEqual([]);
  });

  it('ignores anchors in example data and extensions', async () => {
    const literal = { $anchor: 'Pet', $ref: 'unexpected.json' };
    const schemas = {
      A: { example: literal, default: literal, 'x-extra': literal, $ref: '#Pet' },
      B: { properties: { example: { $anchor: 'Pet', $ref: 'needed.json' } } },
    };
    const { calls, readDocument } = reader({ 'https://example.com/api/needed.json': {} });
    await loadDocuments(spec({ components: { schemas } }), { documentUrl: base, readDocument });
    expect(calls).toEqual(['https://example.com/api/needed.json']);
  });

  it.each([false, null, 42, '#/components/schemas/bad~2', '#/%ZZ'])(
    'rejects a malformed schema $ref %j',
    async (ref) => {
      const schemas = { A: { $ref: ref }, 'bad~2': {} };
      await expect(loadDocuments(spec({ components: { schemas } }))).rejects.toMatchObject({
        code: 'invalid_reference',
        location: `${ROOT_URN}#/components/schemas/A`,
      });
    },
  );

  it('rejects a non-string $ref in a Reference Object', async () => {
    const root = spec({ components: { parameters: { id: { $ref: null } } } });
    await expect(loadDocuments(root)).rejects.toMatchObject({
      code: 'invalid_reference',
      location: `${ROOT_URN}#/components/parameters/id`,
    });
  });

  it('treats a $ref to a schema $id as internal', async () => {
    const root = spec({
      components: {
        schemas: {
          Pet: { $ref: 'https://schemas.example.com/pet' },
          Embedded: { $id: 'https://schemas.example.com/pet', type: 'object' },
        },
      },
    });
    await expect(loadDocuments(root, { documentUrl: base })).resolves.toBeDefined();
  });

  it('reads a document that a Reference Object names, though a schema $id has its URL', async () => {
    const root = spec({
      paths: { '/pets': { get: { responses: { 200: { $ref: 'schemas/pet.yaml#/Pets' } } } } },
      components: {
        schemas: { Pet: { $id: 'https://example.com/api/schemas/pet.yaml', type: 'object' } },
      },
    });
    const { calls, readDocument } = reader({
      'https://example.com/api/schemas/pet.yaml': { Pets: { description: 'Pets' } },
    });
    const documents = await loadDocuments(root, { documentUrl: base, readDocument });
    expect(calls).toEqual(['https://example.com/api/schemas/pet.yaml']);
    expect(resolve(documents, '/paths/~1pets/get/responses/200')).toMatchObject({
      url: 'https://example.com/api/schemas/pet.yaml',
      pointer: '/Pets',
    });
  });

  it('resolves schema $refs against the $ids above them, wherever the walk starts', async () => {
    const root = spec({
      paths: {
        '/pets': {
          get: {
            parameters: [
              { $ref: 'shared.json#/parameters/id' },
              { name: 'b', in: 'query', schema: { $ref: '#/components/schemas/A/properties/b' } },
            ],
            responses: {},
          },
        },
      },
      components: {
        schemas: {
          A: { $id: 'https://cdn.example.com/s/a.json', properties: { b: { $ref: 'b.json' } } },
        },
      },
    });
    const { calls, readDocument } = reader({
      'https://example.com/api/shared.json': {
        $id: 'https://cdn.example.com/s/shared.json',
        parameters: { id: { name: 'id', in: 'query', schema: { $ref: 'id.json' } } },
      },
      'https://cdn.example.com/s/b.json': { type: 'string' },
      'https://cdn.example.com/s/id.json': { type: 'string' },
    });
    await loadDocuments(root, { documentUrl: base, readDocument });
    expect(calls.toSorted()).toEqual([
      'https://cdn.example.com/s/b.json',
      'https://cdn.example.com/s/id.json',
      'https://example.com/api/shared.json',
    ]);
  });

  it('follows a schema $ref to an anchor anywhere in its document', async () => {
    const root = spec({ components: { schemas: { Pet: { $ref: 'shared.yaml#Pet' } } } });
    const { calls, readDocument } = reader({
      'https://example.com/api/shared.yaml': {
        components: {
          schemas: { Pet: { $anchor: 'Pet', properties: { tag: { $ref: 'tag.yaml' } } } },
        },
      },
      'https://example.com/api/tag.yaml': { type: 'string' },
    });
    await loadDocuments(root, { documentUrl: base, readDocument });
    expect(calls).toEqual([
      'https://example.com/api/shared.yaml',
      'https://example.com/api/tag.yaml',
    ]);
  });

  it('recognizes anchors inside a parameter loaded from a partial document', async () => {
    const root = spec({ paths: pathParameter('params.yaml#/id') });
    const schema = { $defs: { Id: { $anchor: 'Id', type: 'integer' } }, $ref: '#Id' };
    const { calls, readDocument } = reader({
      'https://example.com/api/params.yaml': { id: { name: 'id', in: 'path', schema } },
    });
    await loadDocuments(root, { documentUrl: base, readDocument });
    expect(calls).toEqual(['https://example.com/api/params.yaml']);
  });

  it('rejects an anchor that names nothing in its document', async () => {
    const { readDocument } = reader({
      'https://example.com/api/shared.yaml': {
        $defs: {
          Pet: { $anchor: 'Pet' },
          // The nested `$id` puts this anchor at https://example.com/tag#Tag.
          Tag: { $id: 'https://example.com/tag', $anchor: 'Tag' },
        },
      },
    });
    const load = (anchor: string): Promise<Documents> =>
      loadDocuments(spec({ components: { schemas: { A: { $ref: `shared.yaml#${anchor}` } } } }), {
        documentUrl: base,
        readDocument,
      });
    const error = { code: 'unresolved_reference', location: `${base}#/components/schemas/A` };
    await expect(load('Pett')).rejects.toMatchObject(error);
    await expect(load('Tag')).rejects.toMatchObject(error);
  });

  it.each([
    ['an Operation', { '/pets': { get: { $ref: 'ops.yaml#/list' } } }, '/paths/~1pets/get'],
    [
      'a content map',
      { '/pets': { post: { requestBody: { content: { $ref: 'media.yaml' } } } } },
      '/paths/~1pets/post/requestBody/content',
    ],
    [
      'a parameter list',
      { '/pets': { parameters: { $ref: 'params.yaml' } } },
      '/paths/~1pets/parameters',
    ],
  ])('rejects a $ref in place of %s', async (_, paths, pointer) => {
    await expect(loadDocuments(spec({ paths }), { documentUrl: base })).rejects.toMatchObject({
      code: 'invalid_reference',
      location: `${base}#${pointer}`,
    });
  });

  it('needs readDocument for an external document, and documentUrl for a relative $ref', async () => {
    const root = spec({ paths: pathParameter('params.yaml#/id') });
    await expect(loadDocuments(root, { documentUrl: base })).rejects.toMatchObject({
      code: 'missing_reader',
      location: `${base}#/paths/~1pets~1%7Bid%7D/get/parameters/0`,
    });
    const { readDocument } = reader({});
    await expect(loadDocuments(root, { readDocument })).rejects.toMatchObject({
      code: 'missing_base_url',
    });
  });

  it('reports a failed read with its cause', async () => {
    const root = spec({ paths: pathParameter('params.yaml#/id') });
    const { readDocument } = reader({});
    await expect(loadDocuments(root, { documentUrl: base, readDocument })).rejects.toMatchObject({
      code: 'read_failed',
      location: 'https://example.com/api/params.yaml',
      cause: expect.any(Error) as unknown,
    });
  });

  it('rejects conflicting operations across a Path Item reference', async () => {
    const root = spec({
      paths: { '/pets': { $ref: '#/components/pathItems/pets', summary: 'ok', get: {} } },
      components: { pathItems: { pets: { get: {} } } },
    });
    await expect(loadDocuments(root, { documentUrl: base })).rejects.toMatchObject({
      code: 'reference_siblings',
      pointer: '/paths/~1pets/get',
    });
  });
});

describe('a $ref inside a map', () => {
  it("expands into a reference per entry, and the map's own entries win", async () => {
    const pet = { properties: { name: { type: 'string' } } };
    const root = spec({
      components: { schemas: { $ref: 'schemas.yaml', Pet: pet, Tag: { type: 'string' } } },
    });
    const { readDocument } = reader({
      'https://example.com/api/schemas.yaml': {
        NewPet: { type: 'object' },
        Tag: { type: 'integer' },
      },
    });
    const documents = await loadExpressDocuments(root, { documentUrl: base, readDocument });
    expect(documents.byUrl.get(base)).not.toBe(root);
    const schemas = evaluatePointer(documents.byUrl.get(base), '/components/schemas');
    expect(schemas).toEqual({
      NewPet: { $ref: 'https://example.com/api/schemas.yaml#/NewPet' },
      Pet: pet,
      Tag: { type: 'string' },
    });
    expect(evaluatePointer(schemas, '/Pet')).toBe(pet);
    expect(resolve(documents, '/components/schemas/NewPet')).toEqual({
      url: 'https://example.com/api/schemas.yaml',
      pointer: '/NewPet',
      value: { type: 'object' },
    });
  });

  it('expands maps the target itself expands', async () => {
    const root = spec({
      paths: pathParameter('#/components/parameters/id'),
      components: { parameters: { $ref: 'a.yaml#/parameters' } },
    });
    const { readDocument } = reader({
      'https://example.com/api/a.yaml': { parameters: { $ref: 'b.yaml' } },
      'https://example.com/api/b.yaml': { id: { name: 'id', in: 'path' } },
    });
    const documents = await loadExpressDocuments(root, { documentUrl: base, readDocument });
    expect(resolve(documents, '/paths/~1pets~1{id}/get/parameters/0')).toMatchObject({
      url: 'https://example.com/api/b.yaml',
      pointer: '/id',
    });
  });

  it('follows a standard callback reference without rewriting its source', async () => {
    const onEvent = { $ref: '#/components/callbacks/onEvent', description: 'On event' };
    const callback = { '{$request.body#/url}': { post: { responses: {} } } };
    const root = spec({
      paths: { '/pets': { post: { responses: {}, callbacks: { onEvent } } } },
      components: { callbacks: { onEvent: callback } },
    });

    const documents = await loadDocuments(root, { documentUrl: base });
    expect(documents.byUrl.get(base)).toBe(root);
    expect(resolve(documents, '/paths/~1pets/post/callbacks/onEvent').value).toBe(callback);
  });

  it('handles long chains of map references without recursion', async () => {
    const maps = Array.from({ length: 5000 }, (_, index) => ({ $ref: `#/maps/${index + 1}` }));
    const root = spec({ components: { schemas: { $ref: '#/maps/0' } }, maps: [...maps, {}] });
    const documents = await loadExpressDocuments(root);
    expect(evaluatePointer(documents.byUrl.get(ROOT_URN), '/components/schemas')).toEqual({});
  });

  it('rejects a cycle of map $refs', async () => {
    const root = spec({ components: { schemas: { $ref: 'a.yaml' } } });
    const { readDocument } = reader({
      'https://example.com/api/a.yaml': { $ref: 'b.yaml' },
      'https://example.com/api/b.yaml': { $ref: 'a.yaml' },
    });
    await expect(
      loadExpressDocuments(root, { documentUrl: base, readDocument }),
    ).rejects.toMatchObject({
      code: 'reference_cycle',
    });
  });
});

async function loadFixture(
  name: string,
  load = loadDocuments,
): Promise<{ documents: Documents; calls: readonly string[] }> {
  const url = fixtureUrl(name).href;
  const calls: string[] = [];
  const source = await loadDocument(url);
  const documents = await load(deepFreeze(source), {
    documentUrl: url,
    readDocument: async (u) => {
      calls.push(u);
      return deepFreeze(await loadDocument(u));
    },
  });
  return { documents, calls };
}

describe('EOV fixtures', () => {
  it.each(['eov/resources/openapi.yaml', 'eov/resources/path.level.parameters.yaml'])(
    'rejects EOV extensions in %s by default',
    async (name) => {
      await expect(loadFixture(name)).rejects.toMatchObject({ code: 'invalid_reference' });
    },
  );

  it('accepts slashless OpenAPI pointers for Express', async () => {
    const { documents } = await loadFixture(
      'eov/resources/path.level.parameters.yaml',
      loadExpressDocuments,
    );
    expect(resolve(documents, '/paths/~1path_level_parameters/parameters/0').pointer).toBe(
      '/components/parameters/pathLevelParameter',
    );
  });

  it('keeps schema anchors distinct from slashless pointers for Express', async () => {
    const root = spec({ Pet: {}, components: { schemas: { A: { $ref: '#Pet' } } } });
    await expect(loadExpressDocuments(root)).rejects.toMatchObject({
      code: 'unresolved_reference',
    });
  });

  it('merges the external maps in openapi.yaml', async () => {
    const { documents, calls } = await loadFixture(
      'eov/resources/openapi.yaml',
      loadExpressDocuments,
    );
    expect(calls.map((u) => u.slice(u.lastIndexOf('/') + 1)).toSorted()).toEqual([
      'xt.newpet.yaml',
      'xt.openapi.parameters.yaml',
    ]);
    expect(resolve(documents, '/components/schemas/NewPet').pointer).toBe('/NewPet');
    expect(resolve(documents, '/paths/~1pets~1{id}/get/parameters/0').pointer).toBe(
      '/parameters/id',
    );
  });

  it('follows escaped pointers to path items in another file', async () => {
    const { documents } = await loadFixture('eov/resources/escaped.characters.in.path.yaml');
    const login = resolve(documents, '/paths/~1auth~1login');
    expect(login.url).toBe(fixtureUrl('eov/resources/sub_files/paths/auth.yaml').href);
    expect(login.pointer).toBe('/paths/~1auth~1login');
    expect(login.value).toHaveProperty('post');
  });

  it("resolves OpenAPI 3.1's components.pathItems", async () => {
    const { documents } = await loadFixture('eov/openapi_3.1/resources/components_path_items.yaml');
    expect(resolve(documents, '/paths/~1entity').pointer).toBe('/components/pathItems/entity');
  });
});
