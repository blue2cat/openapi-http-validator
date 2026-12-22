import type { ValidateFunction } from 'ajv/dist/2020.js';

import {
  childSchemas,
  DocumentError,
  type Documents,
  formatLocation,
  isRecord,
  type Located,
  type SchemaEntry,
} from './documents.ts';
import type { ValidationIssue } from './errors.ts';
import { appendPointer } from './json-pointer.ts';
import { compileContext, compileValue } from './schema-context.ts';
import type { HttpRequest, HeaderValues } from './types.ts';

const mediaTypeName = /[a-z0-9][a-z0-9!#$&^_.+-]*/.source;
const jsonSuffix = new RegExp(String.raw`^${mediaTypeName}/${mediaTypeName}\+json$`);

export function isJson(type: string): boolean {
  return type === 'application/json' || jsonSuffix.test(type);
}

// Unsupported dynamic references can fall back to the wrapper validator.
export function checkSchema(at: Located): void {
  if (!isRecord(at.value)) {
    return;
  }
  if (Object.hasOwn(at.value, '$dynamicRef') || Object.hasOwn(at.value, '$async')) {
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

export function normalizeHeaders(request: Pick<HttpRequest, 'headers'>): HeaderValues {
  const headers = new Map<string, string | string[]>();
  for (const [name, value] of Object.entries(request.headers ?? {})) {
    if (value === undefined || (typeof value !== 'string' && value.length === 0)) {
      continue;
    }
    const key = name.toLowerCase();
    const previous = headers.get(key);
    if (previous === undefined) {
      headers.set(key, typeof value === 'string' ? value : [...value]);
      continue;
    }

    const lines = typeof previous === 'string' ? [previous] : previous;
    if (typeof value === 'string') {
      lines.push(value);
    } else {
      for (const line of value) {
        lines.push(line);
      }
    }
    headers.set(key, lines);
  }
  return Object.fromEntries(headers);
}

export function parseContentType(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  const [type = ''] = value.split(';', 1);
  const trimmed = type.trim();
  return trimmed.toLowerCase();
}

export function collectSchemaIssues(
  issues: ValidationIssue[],
  validate: ValidateFunction,
  location: 'body' | 'path' | 'header' | 'query' | 'cookie' | 'response',
  prefix: string,
): void {
  for (const error of validate.errors ?? []) {
    let path = prefix + error.instancePath.slice('/value'.length);
    const property: unknown =
      error.params.missingProperty ??
      error.params.additionalProperty ??
      error.params.unevaluatedProperty ??
      error.params.propertyName ??
      error.propertyName;
    if (typeof property === 'string' && error.instancePath !== '') {
      path = appendPointer(path, property);
    }
    issues.push({
      in: location,
      path,
      code: error.keyword,
      message: 'Value failed schema validation',
    });
  }
}
