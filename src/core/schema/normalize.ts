import { isRecord, isReference } from '../documents/location.ts';
import { subschemas, subschemaMaps } from '../documents/shapes.ts';
import type { SchemaEntry } from '../documents/types.ts';
import type { Version } from '../documents/version.ts';

export function normalizeSchema(entry: SchemaEntry): SchemaEntry {
  const value = normalizeSchemaValue(entry.value, entry.version);
  return { ...entry, value };
}

function normalizeSchemaValue(value: unknown, version: Version): unknown {
  if (!isRecord(value)) {
    return value;
  }

  // A 3.0 Reference Object replaces the entire schema, including any siblings.
  if (version === '3.0' && isReference(value)) {
    return { $ref: value.$ref };
  }

  const schema = normalizeKeywords(value, version);
  for (const keyword of subschemas) {
    if (!Object.hasOwn(schema, keyword)) {
      continue;
    }

    const child = schema[keyword];
    if (Array.isArray(child)) {
      schema[keyword] = child.map((item: unknown) => normalizeSchemaValue(item, version));
    } else {
      schema[keyword] = normalizeSchemaValue(child, version);
    }
  }

  for (const keyword of subschemaMaps) {
    if (!Object.hasOwn(schema, keyword)) {
      continue;
    }

    const map = schema[keyword];
    if (isRecord(map)) {
      schema[keyword] = normalizeSchemaMap(map, version);
    }
  }

  return schema;
}

function normalizeSchemaMap(
  map: Readonly<Record<string, unknown>>,
  version: Version,
): Record<string, unknown> {
  const normalized = { ...map };
  for (const [key, child] of Object.entries(normalized)) {
    normalized[key] = normalizeSchemaValue(child, version);
  }
  return normalized;
}

const bounds = [
  ['minimum', 'exclusiveMinimum'],
  ['maximum', 'exclusiveMaximum'],
] as const;

function normalizeKeywords(
  value: Readonly<Record<string, unknown>>,
  version: Version,
): Record<string, unknown> {
  const schema = { ...value };
  // Ajv also interprets nullable in 3.1, where it has no validation semantics.
  const { nullable } = schema;
  delete schema.nullable;

  if (version === '3.1') {
    return schema;
  }

  if (nullable === true && typeof schema.type === 'string') {
    schema.type = [schema.type, 'null'];
  }

  for (const [bound, exclusive] of bounds) {
    const isExclusive = schema[exclusive];
    if (typeof isExclusive !== 'boolean') {
      continue;
    }

    const limit = schema[bound];
    if (isExclusive && typeof limit === 'number') {
      schema[exclusive] = limit;
      delete schema[bound];
    } else {
      delete schema[exclusive];
    }
  }

  return schema;
}
