import { child, isList, isRecord, isReference, type Located } from './location.ts';
import { fields, type Shape, subschemaMaps, subschemas } from './shapes.ts';

export type OpenApiShape = Exclude<Shape, 'schema'>;

export function* childFields(at: Located, shape: OpenApiShape): Generator<[Located, Shape]> {
  const { value } = at;
  if (typeof shape !== 'string' && 'list' in shape) {
    if (!isList(value)) {
      return;
    }

    for (const index of value.keys()) {
      yield [child(at, index), shape.list];
    }
    return;
  }

  if (!isRecord(value)) {
    return;
  }

  if (typeof shape === 'string') {
    for (const [key, field] of Object.entries(fields[shape])) {
      if (Object.hasOwn(value, key)) {
        yield [child(at, key), field];
      }
    }
    return;
  }

  for (const key of Object.keys(value)) {
    if (shape.extensions && key.startsWith('x-')) {
      continue;
    }

    yield [child(at, key), shape.map];
  }
}

export function* childSchemas(at: Located): Generator<Located> {
  const { value } = at;
  if (!isRecord(value)) {
    return;
  }

  for (const keyword of subschemas) {
    if (!Object.hasOwn(value, keyword)) {
      continue;
    }

    const schema = child(at, keyword);
    if (isList(schema.value)) {
      for (const index of schema.value.keys()) {
        yield child(schema, index);
      }
    } else {
      yield schema;
    }
  }

  for (const keyword of subschemaMaps) {
    if (!Object.hasOwn(value, keyword)) {
      continue;
    }

    const map = child(at, keyword);
    if (!isRecord(map.value)) {
      continue;
    }

    for (const key of Object.keys(map.value)) {
      yield child(map, key);
    }
  }
}

export function* documentSchemas(at: Located, shape: Shape): Generator<Located> {
  if (shape === 'schema') {
    yield at;
    return;
  }

  if (isReference(at.value)) {
    return;
  }

  for (const [field, fieldShape] of childFields(at, shape)) {
    yield* documentSchemas(field, fieldShape);
  }
}
