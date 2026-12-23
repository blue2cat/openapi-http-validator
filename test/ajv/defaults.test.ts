import { Ajv2020 } from 'ajv/dist/2020.js';
import { expect, it } from 'vitest';

import { loadDocuments } from '../../src/core/documents/load.ts';
import { compileContext, compileValue } from '../../src/core/schema/context.ts';

// These cover the internal Ajv behavior that schema/alternatives.ts relies on.
const branch = {
  type: 'object',
  required: ['size'],
  properties: { size: { type: 'integer', default: 1 }, tags: { default: ['new'] } },
};

async function compile(schema: object) {
  const spec = { openapi: '3.1.0', components: { schemas: { Root: schema } } };
  const documents = await loadDocuments(spec);
  const context = compileContext(documents, { useDefaults: true });
  return compileValue(context, documents.rootUrl + '#/components/schemas/Root');
}

it.each(['oneOf', 'anyOf'])('stock Ajv still ignores defaults inside %s', (keyword) => {
  const ajv = new Ajv2020({ strict: false, useDefaults: true });
  const validate = ajv.compile({ [keyword]: [branch] });

  expect(validate({})).toBe(false);
});

it.each(['oneOf', 'anyOf'])('applies %s defaults before checking required', async (keyword) => {
  const validate = await compile({ [keyword]: [branch] });
  const holder = { value: {} };

  expect(validate(holder)).toBe(true);
  expect(holder.value).toEqual({ size: 1, tags: ['new'] });
});

it('keeps only the defaults of the branch that matched', async () => {
  const other = { type: 'object', required: ['name'], properties: { kind: { default: 'other' } } };
  const validate = await compile({ anyOf: [other, branch] });
  const holder = { value: {} };

  expect(validate(holder)).toBe(true);
  expect(holder.value).toEqual({ size: 1, tags: ['new'] });
});

it('gives each value its own copy of an object default', async () => {
  const validate = await compile({ anyOf: [branch] });
  const first: { value: { tags?: string[] } } = { value: {} };
  const second = { value: {} };

  validate(first);
  first.value.tags?.push('changed');
  validate(second);

  expect(second.value).toEqual({ size: 1, tags: ['new'] });
});
