import { formatLocation, isList, isRecord, type Located } from '../documents/location.ts';
import type { SchemaIndex, Source } from '../documents/source.ts';
import { isJson, parseParameterMediaType } from '../http/media.ts';
import { appendPointer } from '../json-pointer.ts';
import type { Parameter } from '../operations.ts';
import { createCompiler } from '../schema/compiler.ts';
import type { SchemaPolicies } from '../schema/policy.ts';
import type { ParameterCheck } from './value.ts';

type CompileParameter = (parameter: Parameter) => ParameterCheck & ParameterShape;

export function createParameterCompiler(
  documents: Source,
  policies: SchemaPolicies,
): CompileParameter {
  const compileParameter = createCompiler(documents, policies.parameter);
  const compileJson = createCompiler(documents, policies.jsonParameter);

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

      const shape = resolveShape(documents.schemas, schema);
      const validate = compileParameter(schema);
      return { ...shape, required, validate, json: false };
    }

    const [entry] = content;
    const { style, explode } = definition;
    const hasSerialization = style !== undefined || explode !== undefined;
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
    const validate = media.schema ? compile(media.schema) : undefined;
    // Content occupies one field even when the decoded value is an array or object.
    return { kind: 'scalar', properties: new Set(), additional: false, required, validate, json };
  };
}

interface ParameterShape {
  kind: 'scalar' | 'array' | 'object';
  properties: Set<string>;
  additional: boolean;
}

function resolveShape(schemas: SchemaIndex, schema: Located): ParameterShape {
  const shape: ParameterShape = { kind: 'scalar', properties: new Set(), additional: false };
  const visited = new Set<string>();

  function visit(at: Located): void {
    const location = formatLocation(at);
    if (!isRecord(at.value) || visited.has(location)) {
      return;
    }

    visited.add(location);
    const { type: declared, properties, additionalProperties: additional } = at.value;
    const types = isList(declared) ? declared : [declared];
    for (const type of types) {
      if (type === 'array' || type === 'object') {
        shape.kind = type;
      }
    }

    if (isRecord(properties)) {
      for (const name of Object.keys(properties)) {
        shape.properties.add(name);
      }
    }

    shape.additional ||= additional === true || isRecord(additional);

    // A reference or combinator can supply the type and properties.
    const target = schemas.resolveTarget(at);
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
