import {
  childSchemas,
  type Documents,
  formatLocation,
  isList,
  isRecord,
  type Located,
} from './documents.ts';
import { isJson, parseParameterMediaType } from './http/media.ts';
import { appendPointer } from './json-pointer.ts';
import type { Parameter } from './operations.ts';
import type { ParameterCheck } from './parameter-value.ts';
import { createCompiler } from './schema/compiler.ts';

type CompileParameter = (parameter: Parameter) => ParameterCheck & ParameterShape;

export function createParameterCompiler(
  documents: Documents,
  policy: Parameters<typeof createCompiler>[1],
): CompileParameter {
  const schemas = new Map<string, Located>();
  for (const entry of documents.schemaEntries) {
    indexSchema(entry);
  }

  function indexSchema(at: Located): void {
    schemas.set(formatLocation(at), at);
    for (const nested of childSchemas(at)) {
      indexSchema(nested);
    }
  }

  const compileParameter = createCompiler(documents, { ...policy, coerceTypes: true });
  const compileJson = createCompiler(documents, { ...policy, coerceTypes: false });

  return function compileParameterValue({
    definition,
    schema,
    content,
  }: Parameter): ParameterCheck & ParameterShape {
    const required = definition.in === 'path' || definition.required === true;
    if (definition.content === undefined) {
      if (!schema) {
        throw new TypeError('Expected a parameter schema or content');
      }
      const shape = resolveShape(schemas, documents.schemaTargets, schema);
      const validate = compileParameter(schema);
      return { ...shape, required, validate, json: false };
    }

    const [entry] = content;
    const hasSerialization = definition.style !== undefined || definition.explode !== undefined;
    if (!entry || content.size !== 1 || schema || hasSerialization) {
      throw new TypeError('Expected one parameter media type without schema, style or explode');
    }
    const [mediaType, media] = entry;
    const type = parseParameterMediaType(mediaType);
    const json = isJson(type);
    if (!json && type !== 'text/plain') {
      throw new TypeError('Unsupported parameter media type');
    }
    const compile = json ? compileJson : compileParameter;
    const validate = media.schema && compile(media.schema);
    // Content occupies one field even when the decoded value is an array or object.
    return { kind: 'scalar', properties: new Set(), additional: false, required, validate, json };
  };
}

interface ParameterShape {
  kind: 'scalar' | 'array' | 'object';
  properties: Set<string>;
  additional: boolean;
}

function resolveShape(
  schemas: ReadonlyMap<string, Located>,
  targets: Documents['schemaTargets'],
  schema: Located,
): ParameterShape {
  const shape: ParameterShape = { kind: 'scalar', properties: new Set(), additional: false };
  const visited = new Set<string>();

  function visit(at: Located): void {
    const location = formatLocation(at);
    if (!isRecord(at.value) || visited.has(location)) {
      return;
    }
    visited.add(location);
    const declared = at.value.type;
    const types = isList(declared) ? declared : [declared];
    for (const type of types) {
      if (type === 'array' || type === 'object') {
        shape.kind = type;
      }
    }
    if (isRecord(at.value.properties)) {
      for (const name of Object.keys(at.value.properties)) {
        shape.properties.add(name);
      }
    }
    const additional = at.value.additionalProperties;
    shape.additional ||= additional === true || isRecord(additional);

    const reference = targets.get(location);
    const target = reference && schemas.get(formatLocation(reference));
    if (target) {
      visit(target);
    }
    for (const keyword of ['allOf', 'anyOf', 'oneOf']) {
      const branches = at.value[keyword];
      if (!isList(branches)) {
        continue;
      }
      const keywordPointer = appendPointer(at.pointer, keyword);
      for (const [index, value] of branches.entries()) {
        const pointer = appendPointer(keywordPointer, index);
        visit({ url: at.url, pointer, value });
      }
    }
  }

  visit(schema);
  return shape;
}
