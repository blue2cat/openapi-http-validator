import type { ValidateFunction } from 'ajv/dist/2020.js';

import { DocumentError } from '../documents/errors.ts';
import { formatLocation, isRecord, type Located } from '../documents/location.ts';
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
    const existing = checks.get(reference);
    if (existing) {
      return existing;
    }

    try {
      context ??= compileContext(documents, policy);
      const validate = compileValue(context, reference);
      const check = createCheck(validate);
      checks.set(reference, check);
      return check;
    } catch (cause) {
      throw new DocumentError('schema_compilation_failed', reference, 'Cannot compile schema', {
        cause,
      });
    }
  };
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
