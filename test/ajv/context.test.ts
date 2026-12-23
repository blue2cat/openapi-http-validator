import { describe, expect, it, vi } from 'vitest';

import { loadDocuments } from '../../src/core/documents/load.ts';
import { compileContext, compileValue } from '../../src/core/schema/context.ts';

const documentUrl = 'https://example.org/api.json';
const component = `${documentUrl}#/components/schemas/`;

function spec(schemas: Record<string, unknown>) {
  return { openapi: '3.1.0', components: { schemas } };
}

describe('2020-12 resource registration', () => {
  it('registers each source once and reuses compiled validators without reads', async () => {
    const files = new Map<string, unknown>([
      ['https://example.org/count', { $anchor: 'number', type: 'integer' }],
      [
        'https://example.org/common',
        spec({ 'a/b~c': { $ref: 'count' }, Name: { $anchor: 'name', type: 'string' } }),
      ],
      [
        'https://example.org/parts',
        { id: { schema: { $ref: 'common#/components/schemas/a~1b~0c' } } },
      ],
    ]);
    const readDocument = vi.fn<(url: string) => Promise<unknown>>(async (url: string) =>
      files.get(url),
    );
    const root = spec({
      Count: { $ref: 'count' },
      RootAnchor: { $ref: 'count#number' },
      Pointer: { $ref: 'common#/components/schemas/a~1b~0c' },
      Anchor: { $ref: 'common#name' },
      Partial: { $ref: 'parts#/id/schema' },
      Local: { $ref: '#/components/schemas/Count', minimum: 2 },
    });
    const documents = await loadDocuments(root, { documentUrl, readDocument });
    const context = compileContext(documents);
    const compile = vi.spyOn(context, 'compile');
    const cases = [
      ['Count', 1, '1'],
      ['RootAnchor', 0, true],
      ['Pointer', 3, false],
      ['Anchor', 'cat', 1],
      ['Partial', 0, '0'],
      ['Local', 2, 1],
    ] as const;
    const checks = cases.map(([name, good, bad]) => ({
      validate: compileValue(context, component + name),
      good,
      bad,
    }));

    expect(readDocument).toHaveBeenCalledTimes(3);
    expect(compile).toHaveBeenCalledTimes(cases.length);
    for (const { validate, good, bad } of checks) {
      expect(validate({ value: good })).toBe(true);
      expect(validate({ value: bad })).toBe(false);
    }
    expect(readDocument).toHaveBeenCalledTimes(3);
    expect(compile).toHaveBeenCalledTimes(cases.length);
  });

  it('resolves nested resource IDs and anchors without indexing OpenAPI examples', async () => {
    const root = spec({
      Outer: {
        $id: 'nested/',
        $defs: {
          Inner: {
            $id: 'inner',
            $defs: { Positive: { $anchor: 'positive', type: 'integer', minimum: 1 } },
          },
        },
      },
      Direct: { $ref: '#/components/schemas/Outer/$defs/Inner/$defs/Positive' },
      ById: { $ref: 'nested/inner#positive' },
      ByPointer: { $ref: 'nested/inner#/$defs/Positive' },
    });
    const source = { ...root, examples: { fake: { $id: 'nested/inner' } } };
    const documents = await loadDocuments(source, { documentUrl });
    const context = compileContext(documents);

    for (const name of ['ById', 'ByPointer', 'Direct']) {
      const validate = compileValue(context, component + name);
      expect(validate({ value: 1 })).toBe(true);
      expect(validate({ value: 0 })).toBe(false);
    }
  });

  it('follows recursive pointers with the default root URN', async () => {
    const node = { type: 'object', properties: { next: { $ref: '#/components/schemas/Node' } } };
    const documents = await loadDocuments(spec({ Node: node }));
    const context = compileContext(documents);
    const validate = compileValue(context, documents.rootUrl + '#/components/schemas/Node');

    expect(validate({ value: { next: {} } })).toBe(true);
    expect(validate({ value: { next: 1 } })).toBe(false);
  });

  const tree = {
    $dynamicAnchor: 'node',
    type: 'object',
    properties: { child: { $dynamicRef: '#node' } },
  };

  it('propagates a dynamic anchor override across a static file reference', async () => {
    const strict = { $dynamicAnchor: 'node', $ref: 'tree', unevaluatedProperties: false };
    const documents = await loadDocuments(spec({ Tree: { $ref: 'strict' } }), {
      documentUrl,
      readDocument: async (url) => (url.endsWith('/strict') ? strict : tree),
    });
    const context = compileContext(documents);
    const validate = compileValue(context, component + 'Tree');

    expect(validate({ value: { child: {} } })).toBe(true);
    expect(validate({ value: { child: { extra: true } } })).toBe(false);
  });

  it('discovers external dynamic references but fails compilation before validation', async () => {
    const documents = await loadDocuments(spec({ Tree: { $dynamicRef: 'tree#node' } }), {
      documentUrl,
      readDocument: async () => tree,
    });
    const context = compileContext(documents);

    expect(() => compileValue(context, component + 'Tree')).toThrow(Error);
  });

  it('rejects ambiguous anchors even when discovery found a target', async () => {
    const documents = await loadDocuments(
      spec({ A: { $anchor: 'x' }, B: { $anchor: 'x' }, C: { $ref: '#x' } }),
      { documentUrl },
    );

    expect(() => compileContext(documents)).toThrow(Error);
  });
});

describe('independent request and response contexts', () => {
  const body = {
    type: 'object',
    additionalProperties: false,
    properties: { limit: { type: 'integer', default: 10 }, name: { type: 'string' } },
  };
  const source = spec({ Body: body, Limit: { type: 'integer' } });

  it.each([
    { policy: { coerceTypes: true }, input: { limit: '2' }, output: { limit: 2 }, errors: 0 },
    { policy: { useDefaults: true }, input: {}, output: { limit: 10 }, errors: 0 },
    { policy: { removeAdditional: true }, input: { extra: true }, output: {}, errors: 0 },
    {
      policy: { allErrors: true },
      input: { limit: false, name: 1 },
      output: { limit: false, name: 1 },
      errors: 2,
    },
  ])('isolates $policy for the same schema identity', async ({ policy, input, output, errors }) => {
    const documents = await loadDocuments(source, { documentUrl });
    const requestContext = compileContext(documents, policy);
    const responseContext = compileContext(documents);
    const request = compileValue(requestContext, component + 'Body');
    const response = compileValue(responseContext, component + 'Body');
    const copy = { value: structuredClone(input) };
    const original = { value: structuredClone(input) };

    expect(request(copy)).toBe(errors === 0);
    expect(request.errors?.length ?? 0).toBe(errors);
    expect(copy.value).toEqual(output);
    expect(response(original)).toBe('useDefaults' in policy);
    expect(response.errors?.length ?? 0).toBe('useDefaults' in policy ? 0 : 1);
    expect(original.value).toEqual(input);
  });

  it('keeps distinct request and response views of one resource isolated', async () => {
    const input = spec({ Value: { $id: 'value', type: 'string' } });
    const output = spec({ Value: { $id: 'value', type: 'integer' } });
    const request = await loadDocuments(input, { documentUrl });
    const response = await loadDocuments(output, { documentUrl });
    const requestContext = compileContext(request);
    const responseContext = compileContext(response);
    const validateRequest = compileValue(requestContext, component + 'Value');
    const validateResponse = compileValue(responseContext, component + 'Value');

    expect(validateRequest({ value: '1' })).toBe(true);
    expect(validateRequest({ value: 1 })).toBe(false);
    expect(validateResponse({ value: 1 })).toBe(true);
    expect(validateResponse({ value: '1' })).toBe(false);
  });

  it('does not apply a default behind a reference to a missing primitive root', async () => {
    const root = spec({ Limit: { type: 'integer', default: 10 } });
    const documents = await loadDocuments(root, { documentUrl });
    const context = compileContext(documents, { useDefaults: true });
    const validate = compileValue(context, component + 'Limit');
    const missing = {};

    expect(validate(missing)).toBe(false);
    expect(missing).toEqual({});
    expect(validate({ value: 0 })).toBe(true);
  });

  it('retains a coerced primitive on the wrapper only', async () => {
    const documents = await loadDocuments(source, { documentUrl });
    const context = compileContext(documents, { coerceTypes: true });
    const validate = compileValue(context, component + 'Limit');
    const copy = { value: '0' };

    expect(validate(copy)).toBe(true);
    expect(copy.value).toBe(0);
    expect(validate({ value: 'bad' })).toBe(false);
  });
});
