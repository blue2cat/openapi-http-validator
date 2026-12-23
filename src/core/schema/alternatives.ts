import { _, type Ajv2020, type KeywordCxt } from 'ajv/dist/2020.js';
import { assignDefaults } from 'ajv/dist/compile/validate/defaults.js';

import { isRecord, type Located } from '../documents/location.ts';
import { childSchemas } from '../documents/traversal.ts';

export function compileAlternatives(context: Ajv2020, schemas: readonly Located[]): void {
  let branchDepth = 0;
  if (context.opts.useDefaults) {
    registerBranchDefaults(context, schemas, () => branchDepth > 0);
  }

  for (const keyword of ['oneOf', 'anyOf']) {
    context.removeKeyword(keyword);
    context.addKeyword({
      keyword,
      schemaType: 'array',
      trackErrors: true,
      code(check) {
        branchDepth++;
        compileBranches(check);
        branchDepth--;
      },
    });
  }

  context.removeKeyword('propertyNames');
  context.addKeyword({
    keyword: 'propertyNames',
    type: 'object',
    before: 'additionalProperties',
    error: {
      message: 'Invalid property name',
      params: ({ params }) => _`{propertyName: ${params.propertyName}}`,
    },
    code: compilePropertyNames,
  });
}

// A key has no writable parent slot. Give even separately compiled references
// a temporary parent so coercion and branch selection cannot overwrite a field.
function compilePropertyNames(check: KeywordCxt): void {
  const { data, gen, keyword } = check;
  const object = gen.const('object', data);
  const valid = gen.var('valid', true);
  gen.assign(data, _`Object.create(null)`);
  gen.forIn('key', object, (key) => {
    const value = gen.let('value', key);
    check.subschema({ keyword, data: value, propertyName: key, compositeRule: true }, valid);
    gen.if(_`!${valid}`, () => {
      check.error(true, { propertyName: key });
      if (!check.allErrors) {
        gen.break();
      }
    });
  });
  gen.assign(data, object);
  check.ok(valid);
}

function compileBranches(check: KeywordCxt): void {
  const { data, gen, it, keyword } = check;
  const schema: unknown = check.schema;
  if (!Array.isArray(schema)) {
    throw new TypeError('Expected an array of schemas');
  }

  // A referenced validator can replace a primitive through its parent slot.
  // Keep that slot and the local value in sync for every trial.
  const slot = _`${it.parentData}[${it.parentDataProperty}]`;
  const original = gen.const('original', data);
  const needsCopy = gen.const(
    'needsCopy',
    _`${original} !== null && typeof ${original} === "object"`,
  );
  const selected = gen.let('selected', original);
  const matches = gen.let('matches', 0);

  for (const schemaProp of schema.keys()) {
    gen.assign(data, _`${needsCopy} ? structuredClone(${original}) : ${original}`);
    gen.assign(slot, data);

    const valid = gen.name('valid');
    // A failed trial must stop only its own branch unless allErrors is on.
    const branch = check.subschema({ keyword, schemaProp, compositeRule: true }, valid);
    gen.if(valid, () => {
      gen.if(_`${matches} === 0`, () => gen.assign(selected, slot));
      gen.code(_`${matches}++`);
    });
    check.mergeValidEvaluated(branch, valid);
  }

  // Keep the first matching branch's changes, or restore the original on failure.
  const success = keyword === 'oneOf' ? _`${matches} === 1` : _`${matches} > 0`;
  gen.assign(data, _`${success} ? ${selected} : ${original}`);
  gen.assign(slot, data);
  check.result(
    success,
    () => check.reset(),
    () => check.error(true),
  );
}

// Ajv normally suppresses defaults in composite rules because trials share
// data. Our trials own their copies, so defaults can run before required.
//
// Ajv has no public option for this, so we call its internal assignDefaults
// with compositeRule turned off. That module isn't covered by semver.
// test/ajv/defaults.test.ts covers what we rely on. Run it on every Ajv upgrade.
function registerBranchDefaults(
  context: Ajv2020,
  schemas: readonly Located[],
  isInBranch: () => boolean,
): void {
  const keyword = 'x-branch-defaults';
  context.addKeyword({
    keyword,
    type: 'object',
    before: 'maxProperties',
    code({ it }) {
      if (isInBranch() && it.compositeRule && it.createErrors !== false) {
        assignDefaults({ ...it, compositeRule: false }, 'object');
      }
    },
  });

  for (const schema of schemas) {
    markBranchDefaults(schema, keyword);
  }
}

function markBranchDefaults(at: Located, keyword: string): void {
  if (!isRecord(at.value)) {
    return;
  }

  const { properties } = at.value;
  if (isRecord(properties)) {
    const values = Object.values(properties);
    if (values.some((value) => isRecord(value) && value.default !== undefined)) {
      Reflect.set(at.value, keyword, true);
    }
  }

  for (const nested of childSchemas(at)) {
    markBranchDefaults(nested, keyword);
  }
}
