import type { ValidateFunction } from 'ajv/dist/2020.js';

import {
  childSchemas,
  DocumentError,
  type Documents,
  formatLocation,
  isRecord,
  type Located,
  type SchemaEntry,
} from '../documents.ts';
import { compileContext, compileValue } from '../schema-context.ts';

// Unsupported dynamic references can fall back to the wrapper validator.
export function checkSchema(at: Located): void {
  const { value } = at;
  if (!isRecord(value)) {
    return;
  }

  if (Object.hasOwn(value, '$dynamicRef') || Object.hasOwn(value, '$async')) {
    throw new DocumentError(
      'schema_compilation_failed',
      formatLocation(at),
      'Dynamic references and asynchronous schemas are unsupported',
    );
  }

  for (const child of childSchemas(at)) {
    checkSchema(child);
  }
}

export function createCompiler(
  documents: Documents,
  policy: Parameters<typeof compileContext>[1],
): (schema: SchemaEntry) => ValidateFunction {
  let context: ReturnType<typeof compileContext> | undefined;
  const validators = new Map<string, ValidateFunction>();

  return function compileSchema(schema: SchemaEntry): ValidateFunction {
    const reference = formatLocation(schema);
    const existing = validators.get(reference);
    if (existing) {
      return existing;
    }

    try {
      context ??= compileContext(documents, policy);
      const validate = compileValue(context, reference);
      validators.set(reference, validate);
      return validate;
    } catch (cause) {
      throw new DocumentError('schema_compilation_failed', reference, 'Cannot compile schema', {
        cause,
      });
    }
  };
}
