import { type Documents, formatLocation, isList, isRecord, type Located } from './documents.ts';
import { appendPointer } from './json-pointer.ts';
import type { OperationDeclarations } from './operations.ts';
import type { ParameterCheck } from './parameter-value.ts';
import { createCompiler, isJson } from './validation.ts';

type CompileParameter = (
  parameter: OperationDeclarations['parameters'][number],
) => ParameterCheck & ParameterShape;

export function createParameterCompiler(
  documents: Documents,
  policy: Parameters<typeof createCompiler>[1],
): CompileParameter {
  const schemas = new Map<string, Located>();
  for (const entry of documents.schemaEntries) {
    schemas.set(formatLocation(entry), entry);
  }

  const compileParameter = createCompiler(documents, { ...policy, coerceTypes: true });
  const compileJson = createCompiler(documents, { ...policy, coerceTypes: false });

  return function compileParameterValue({
    definition,
    schema,
    content,
  }: OperationDeclarations['parameters'][number]): ParameterCheck & ParameterShape {
    const required = definition.in === 'path' || definition.required === true;
    if (definition.content === undefined) {
      if (!schema) {
        throw new TypeError('Expected a parameter schema or content');
      }
      const shape = resolveShape(schemas, schema);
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

function parseParameterMediaType(name: string): string {
  const [essence = '', ...parameters] = name.split(';');
  for (const parameter of parameters) {
    const [key = ''] = parameter.split('=', 1);
    const normalizedKey = key.trim().toLowerCase();
    if (normalizedKey !== 'charset') {
      throw new TypeError(`Unsupported media type parameter in ${name}`);
    }
  }

  const trimmed = essence.trim();
  return trimmed.toLowerCase();
}

interface ParameterShape {
  kind: 'scalar' | 'array' | 'object';
  properties: Set<string>;
  additional: boolean;
}

function resolveShape(schemas: ReadonlyMap<string, Located>, schema: Located): ParameterShape {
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

    const target = resolvePointerReference(schemas, at);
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

// Anchors and references relative to an embedded `$id` are left to the compiler.
function resolvePointerReference(
  schemas: ReadonlyMap<string, Located>,
  at: Located,
): Located | undefined {
  const ref = isRecord(at.value) ? at.value.$ref : undefined;
  if (typeof ref !== 'string' || !URL.canParse(ref, at.url)) {
    return undefined;
  }

  const target = new URL(ref, at.url);
  const pointer = decodeURIComponent(target.hash.slice(1));
  target.hash = '';
  const location = formatLocation({ url: target.href, pointer });
  return schemas.get(location);
}
