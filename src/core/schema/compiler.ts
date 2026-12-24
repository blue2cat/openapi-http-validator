import type { ValidateFunction } from 'ajv/dist/2020.js';

import { DocumentError } from '../documents/errors.ts';
import {
  formatLocation,
  isList,
  isRecord,
  isReference,
  type Located,
} from '../documents/location.ts';
import { childSchemas } from '../documents/traversal.ts';
import type { Documents, SchemaEntry } from '../documents/types.ts';
import type { ValidationIssue } from '../errors.ts';
import { compileContext, compileValue, type SchemaPolicy } from './context.ts';
import { collectSchemaIssues, type SchemaTarget } from './issues.ts';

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

export type SchemaResult = { readonly ok: true; readonly value: unknown } | { readonly ok: false };

/**
 * Returns the transformed value, or adds issues and fails. Defaults, coercion
 * and removal change objects in place, so pass a copy of caller-owned input.
 */
export type SchemaCheck = (
  input: unknown,
  target: SchemaTarget,
  issues: ValidationIssue[],
) => SchemaResult;

export type CompileSchema = (schema: SchemaEntry) => SchemaCheck;

export function createCompiler(documents: Documents, policy: SchemaPolicy): CompileSchema {
  let context: ReturnType<typeof compileContext> | undefined;
  const checks = new Map<string, SchemaCheck>();

  return function compileSchema(schema) {
    const reference = formatLocation(schema);
    try {
      const key = schemaKey(schema, documents, reference);
      const existing = checks.get(key);
      if (existing) {
        return existing;
      }

      context ??= compileContext(documents, policy);
      const validate = compileValue(context, reference);
      const check = createCheck(validate);
      checks.set(key, check);
      return check;
    } catch (cause) {
      throw new DocumentError('schema_compilation_failed', reference, 'Cannot compile schema', {
        cause,
      });
    }
  };
}

function schemaKey(schema: SchemaEntry, documents: Documents, reference: string): string {
  const { value } = schema;
  if (!isRecord(value)) {
    return reference;
  }

  // JSON Schema resolves relative references against the enclosing resource.
  // OpenAPI 3.1 siblings can add constraints of their own.
  if (isReference(value) && Object.keys(value).length === 1) {
    const target = documents.schemaTargets.get(reference);
    if (target) {
      return JSON.stringify([schema.url, value.$ref, formatLocation(target)]);
    }

    return reference;
  }

  // Nested schemas can introduce their own reference scope. Keep their
  // location keys and preserve declaration order for flat schemas.
  for (const [keyword, constraint] of Object.entries(value)) {
    if (keyword.startsWith('$')) {
      return reference;
    }

    if (keyword === 'enum' && isScalarEnum(constraint)) {
      continue;
    }

    if (!isScalar(constraint)) {
      return reference;
    }
  }

  return JSON.stringify(value);
}

// JSON.stringify converts holes to null and can invoke a caller's toJSON.
function isScalarEnum(value: unknown): boolean {
  if (!isList(value) || 'toJSON' in value) {
    return false;
  }

  for (let index = 0; index < value.length; index++) {
    const item = Object.getOwnPropertyDescriptor(value, index);
    if (!isScalar(item?.value)) {
      return false;
    }
  }

  return true;
}

function isScalar(value: unknown): boolean {
  if (typeof value === 'number') {
    return Number.isFinite(value) && !Object.is(value, -0);
  }

  return value === null || typeof value === 'boolean' || typeof value === 'string';
}

function createCheck(validate: ValidateFunction): SchemaCheck {
  return function checkValue(input, target, issues) {
    // compileValue wraps the value so that Ajv can replace a primitive root.
    const holder = { value: input };
    if (!validate(holder)) {
      collectSchemaIssues(issues, validate, target);
      return { ok: false };
    }

    return { ok: true, value: holder.value };
  };
}
