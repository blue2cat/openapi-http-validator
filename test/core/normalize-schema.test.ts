import { describe, expect, it } from 'vitest';

import { loadSource } from '../../src/core/documents/source.ts';
import { compileContext, compileValue } from '../../src/core/schema/context.ts';
import { deepFreeze } from '../parity/helpers.ts';

const documentUrl = 'https://example.org/api.json';
const component = documentUrl + '#/components/schemas/';

function spec(schemas: Record<string, unknown>, openapi = '3.0.4') {
  return deepFreeze({
    openapi,
    info: { title: 'API', version: '1' },
    paths: {},
    components: { schemas },
  });
}

describe('schema normalization', () => {
  it('widens only the local 3.0 type and keeps enum and composition constraints', async () => {
    const source = spec({
      Name: { type: 'string', nullable: true },
      Any: { nullable: true },
      Choice: { type: 'string', nullable: true, enum: ['a'] },
      OptionalChoice: { type: 'string', nullable: true, enum: ['a', null] },
      Intersection: { nullable: true, allOf: [{ type: 'string' }] },
      Union: { oneOf: [{ type: 'string', nullable: true }, { type: 'integer' }] },
      Alias: { $ref: '#/components/schemas/Name', nullable: false, minLength: 3 },
    });

    const documents = await loadSource(source, { documentUrl });
    const context = compileContext(documents);

    for (const name of ['Name', 'Any', 'OptionalChoice', 'Union', 'Alias']) {
      const validate = compileValue(context, component + name);
      expect(validate({ value: null })).toBe(true);
      expect(validate({ value: 'a' })).toBe(true);
    }
    for (const name of ['Choice', 'Intersection']) {
      const validate = compileValue(context, component + name);
      expect(validate({ value: null })).toBe(false);
      expect(validate({ value: 'a' })).toBe(true);
    }
  });

  it('ignores inherited references without reading them', async () => {
    const name = { type: 'string', nullable: true };
    Object.setPrototypeOf(name, {
      get $ref(): never {
        throw new Error('Unexpected inherited reference lookup');
      },
    });
    const source = spec({ Name: name });

    const documents = await loadSource(source, { documentUrl, validateSpec: false });

    expect(documents.schemaEntries[0]?.value).toEqual({ type: ['string', 'null'] });
  });

  it('uses the version of a referenced document for its nested schemas', async () => {
    const source = spec({ Names: { $ref: 'legacy.json#/components/schemas/Names' } }, '3.1.0');
    const legacy = spec({
      Names: { type: 'array', items: { type: 'string', nullable: true } },
    });

    const documents = await loadSource(source, { documentUrl, readDocument: async () => legacy });
    const context = compileContext(documents);
    const validate = compileValue(context, component + 'Names');

    expect(validate({ value: [null] })).toBe(true);
    expect(validate({ value: [1] })).toBe(false);
  });

  it('converts boolean bounds in an external 3.0 fragment at its original pointer', async () => {
    const source = spec({ Range: { $ref: 'ranges.json#/a~1b~0' } });
    const ranges = deepFreeze({
      'a/b~': {
        type: 'array',
        items: { minimum: 0, exclusiveMinimum: true, maximum: 2, exclusiveMaximum: false },
      },
    });

    const documents = await loadSource(source, { documentUrl, readDocument: async () => ranges });
    const context = compileContext(documents);
    const validate = compileValue(context, component + 'Range');

    expect(documents.schemaEntries).toContainEqual({
      url: 'https://example.org/ranges.json',
      pointer: '/a~1b~0',
      version: '3.0',
      value: { type: 'array', items: { exclusiveMinimum: 0, maximum: 2 } },
    });
    expect(validate({ value: [0] })).toBe(false);
    expect(validate({ value: [1, 2] })).toBe(true);
    expect(validate({ value: [3] })).toBe(false);
  });

  it('normalizes schema positions only, even with optional checks disabled', async () => {
    const literal = { type: 'number', nullable: true, maximum: 0, exclusiveMaximum: true };
    const source = spec({
      Data: {
        properties: { nullable: literal },
        default: literal,
        example: literal,
        'x-data': literal,
      },
    });

    const documents = await loadSource(source, { documentUrl, validateSpec: false });

    expect(documents.byUrl.get(documentUrl)).toBe(source);
    expect(documents.schemaEntries[0]?.value).toEqual({
      properties: { nullable: { type: ['number', 'null'], exclusiveMaximum: 0 } },
      default: literal,
      example: literal,
      'x-data': literal,
    });
  });

  it('keeps 3.1 reference siblings, numeric bounds and null unions without enabling nullable', async () => {
    const source = spec(
      {
        Number: { type: ['number', 'null'] },
        Range: { $ref: '#/components/schemas/Number', exclusiveMaximum: 1 },
        Name: { type: 'string', nullable: true },
        Never: false,
      },
      '3.1.0',
    );

    const documents = await loadSource(source, { documentUrl });
    const context = compileContext(documents);
    const range = compileValue(context, component + 'Range');
    const name = compileValue(context, component + 'Name');
    const never = compileValue(context, component + 'Never');

    expect(range({ value: null })).toBe(true);
    expect(range({ value: 1 })).toBe(false);
    expect(name({ value: null })).toBe(false);
    expect(never({ value: null })).toBe(false);
  });
});
