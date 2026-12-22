import { _, type Ajv2020 } from 'ajv/dist/2020.js';

import {
  child,
  childSchemas,
  type Documents,
  formatLocation,
  isList,
  isRecord,
  type Located,
  type SchemaEntry,
} from './documents.ts';

type Access = 'readOnly' | 'writeOnly';

export function registerAccess(context: Ajv2020, keyword: Access): void {
  context.removeKeyword(keyword);
  if (!context.opts.removeAdditional) {
    context.addKeyword({ keyword, before: '$ref', code: (check) => check.fail() });
    return;
  }

  // Strip before validating property values, even if the value is malformed.
  context.addKeyword({
    keyword,
    type: 'object',
    before: 'required',
    code(check) {
      const names: unknown = check.schema;
      if (!isList(names)) {
        return;
      }
      for (const name of names) {
        if (typeof name === 'string') {
          check.gen.code(_`delete ${check.data}[${name}]`);
        }
      }
    },
  });
}

export function compileAccess(
  documents: Documents,
  copies: readonly SchemaEntry[],
  policy: { forbidden: Access; remove: boolean },
): void {
  const { forbidden, remove } = policy;
  const schemas = new Map<string, Located>();
  for (const entry of documents.schemaEntries) {
    index(entry);
  }

  function index(at: Located): void {
    schemas.set(formatLocation(at), at);
    for (const nested of childSchemas(at)) {
      index(nested);
    }
  }

  function isForbidden(at: Located, visited: Set<string>): boolean {
    const key = formatLocation(at);
    if (visited.has(key) || !isRecord(at.value)) {
      return false;
    }
    visited.add(key);
    if (at.value[forbidden] === true) {
      return true;
    }
    const reference = documents.schemaTargets.get(key);
    if (reference) {
      const target = schemas.get(formatLocation(reference));
      if (target && isForbidden(target, visited)) {
        return true;
      }
    }
    const branches = child(at, 'allOf');
    if (isList(branches.value)) {
      for (const position of branches.value.keys()) {
        const branch = child(branches, position);
        if (isForbidden(branch, visited)) {
          return true;
        }
      }
    }
    return false;
  }

  function prepare(at: Located): void {
    if (!isRecord(at.value)) {
      return;
    }
    // Only property positions enforce the annotation. A referenced schema
    // can also be used as a complete body or an array item.
    Reflect.deleteProperty(at.value, forbidden);
    for (const nested of childSchemas(at)) {
      prepare(nested);
    }
    const properties = child(at, 'properties');
    if (!isRecord(properties.value)) {
      return;
    }
    const excluded = new Set<string>();
    for (const name of Object.keys(properties.value)) {
      const property = child(properties, name);
      const original = schemas.get(formatLocation(property));
      if (!original || !isRecord(property.value) || !isForbidden(original, new Set())) {
        continue;
      }
      excluded.add(name);
      Reflect.deleteProperty(property.value, 'default');
      if (!remove) {
        Reflect.set(property.value, forbidden, true);
      }
    }
    if (!excluded.size) {
      return;
    }
    if (remove) {
      Reflect.set(at.value, forbidden, [...excluded]);
    }
    if (isList(at.value.required)) {
      const required = at.value.required.filter(
        (name) => typeof name !== 'string' || !excluded.has(name),
      );
      Reflect.set(at.value, 'required', required);
    }
  }

  for (const copy of copies) {
    prepare(copy);
  }
}
