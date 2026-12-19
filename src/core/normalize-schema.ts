import { subschemas, subschemaMaps } from './document-shapes.ts';
import type { SchemaEntry, Version } from './documents.ts';

export function normalizeSchema(entry: SchemaEntry): SchemaEntry {
  const value = normalizeValue(entry.value, entry.version);
  return { ...entry, value };
}

function normalizeValue(value: unknown, version: Version): unknown {
  if (!isRecord(value)) {
    return value;
  }

  if (version === '3.0' && typeof value.$ref === 'string' && Object.hasOwn(value, '$ref')) {
    return { $ref: value.$ref };
  }

  const schema = version === '3.0' ? normalizeKeywords30(value) : { ...value };
  // Ajv also interprets nullable in 3.1, where it has no validation semantics.
  delete schema.nullable;

  for (const keyword of subschemas) {
    if (!Object.hasOwn(schema, keyword)) {
      continue;
    }

    const child = schema[keyword];
    if (Array.isArray(child)) {
      schema[keyword] = child.map((item: unknown) => normalizeValue(item, version));
    } else {
      schema[keyword] = normalizeValue(child, version);
    }
  }

  for (const keyword of subschemaMaps) {
    const map = schema[keyword];
    if (isRecord(map)) {
      schema[keyword] = normalizeMap(map, version);
    }
  }

  return schema;
}

function normalizeMap(
  map: Readonly<Record<string, unknown>>,
  version: Version,
): Record<string, unknown> {
  const result = { ...map };
  for (const [key, value] of Object.entries(map)) {
    result[key] = normalizeValue(value, version);
  }
  return result;
}

function normalizeKeywords30(value: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const schema = { ...value };
  if (schema.nullable === true && typeof schema.type === 'string') {
    schema.type = [schema.type, 'null'];
  }

  const bounds = [
    ['minimum', 'exclusiveMinimum'],
    ['maximum', 'exclusiveMaximum'],
  ] as const;
  for (const [bound, exclusive] of bounds) {
    if (schema[exclusive] === true && typeof schema[bound] === 'number') {
      schema[exclusive] = schema[bound];
      delete schema[bound];
    } else if (typeof schema[exclusive] === 'boolean') {
      delete schema[exclusive];
    }
  }
  return schema;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
