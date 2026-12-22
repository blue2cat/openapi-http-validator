import { _, type Ajv2020, type KeywordCxt } from 'ajv/dist/2020.js';

export function compileAlternatives(context: Ajv2020): void {
  for (const keyword of ['oneOf', 'anyOf']) {
    const original = context.getKeyword(keyword);
    if (typeof original !== 'object' || !('code' in original)) {
      throw new TypeError(`Missing ${keyword} validator`);
    }
    context.removeKeyword(keyword);
    context.addKeyword({
      keyword,
      schemaType: 'array',
      trackErrors: true,
      code(check) {
        // Property names are immutable keys, without a parent slot to update.
        if (check.it.propertyName) {
          original.code(check);
          return;
        }
        compileBranches(check);
      },
    });
  }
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
  const selected = gen.let('selected', original);
  const matches = gen.let('matches', 0);
  for (const schemaProp of schema.keys()) {
    gen.assign(data, _`structuredClone(${original})`);
    gen.assign(slot, data);
    const valid = gen.name('valid');
    // Collect branch errors without returning early or suppressing defaults.
    const branch = check.subschema({ keyword, schemaProp, allErrors: true }, valid);
    gen.if(valid, () => {
      gen.if(_`${matches} === 0`, () => gen.assign(selected, slot));
      gen.code(_`${matches}++`);
    });
    check.mergeValidEvaluated(branch, valid);
  }
  const success = keyword === 'oneOf' ? _`${matches} === 1` : _`${matches} > 0`;
  gen.assign(data, _`${success} ? ${selected} : ${original}`);
  gen.assign(slot, data);
  check.result(
    success,
    () => check.reset(),
    () => check.error(true),
  );
}
