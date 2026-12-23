import { _, type Ajv2020 } from 'ajv/dist/2020.js';

import { child, formatLocation, isList, isRecord, type Located } from '../documents/location.ts';
import type { SchemaIndex } from '../documents/source.ts';
import { childSchemas } from '../documents/traversal.ts';
import type { SchemaEntry } from '../documents/types.ts';

type Access = 'readOnly' | 'writeOnly';

export function registerAccess(context: Ajv2020, keyword: Access): void {
  context.removeKeyword(keyword);
  // Check the owning object. Ajv skips some property names (e.g. __proto__),
  // and a reference to a property schema can also validate a whole body.
  context.addKeyword({
    keyword,
    type: 'object',
    before: 'maxProperties',
    error: {
      message: 'Forbidden property',
      params: ({ params }) => _`{propertyName: ${params.propertyName}}`,
    },
    code(check) {
      const { data, gen } = check;
      const names: unknown = check.schema;
      if (!isList(names)) {
        return;
      }

      for (const name of names) {
        if (typeof name !== 'string') {
          continue;
        }

        if (context.opts.removeAdditional) {
          gen.code(_`delete ${data}[${name}]`);
          continue;
        }

        check.setParams({ propertyName: name });
        check.fail(_`Object.hasOwn(${data}, ${name})`);
      }
    },
  });
}

export function compileAccess(
  schemas: SchemaIndex,
  copies: readonly SchemaEntry[],
  forbidden: Access,
): void {
  function isForbidden(at: Located, visited: Set<string>): boolean {
    const { value } = at;
    const key = formatLocation(at);
    if (visited.has(key) || !isRecord(value)) {
      return false;
    }

    visited.add(key);
    if (value[forbidden] === true) {
      return true;
    }

    const target = schemas.resolveTarget(at);
    if (target && isForbidden(target, visited)) {
      return true;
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
    const { value } = at;
    if (!isRecord(value)) {
      return;
    }

    // Only property positions enforce the annotation. A referenced schema
    // can also be used as a complete body or an array item.
    Reflect.deleteProperty(value, forbidden);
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
      const original = schemas.lookup(property);
      if (!original || !isRecord(property.value) || !isForbidden(original, new Set())) {
        continue;
      }

      excluded.add(name);
      Reflect.deleteProperty(property.value, 'default');
    }

    if (!excluded.size) {
      return;
    }

    Reflect.set(value, forbidden, [...excluded]);
    // OpenAPI applies `required` to a readOnly property only in responses,
    // and to a writeOnly one only in requests.
    if (isList(value.required)) {
      const required = value.required.filter(
        (name) => typeof name !== 'string' || !excluded.has(name),
      );
      Reflect.set(value, 'required', required);
    }
  }

  for (const copy of copies) {
    prepare(copy);
  }
}
