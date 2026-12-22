import type { ValidateFunction } from 'ajv/dist/2020.js';

import type { SchemaEntry } from './documents.ts';
import type { OperationDeclarations } from './operations.ts';

interface MediaType {
  type: string;
  parameters: Map<string, string>;
}

interface Declaration extends MediaType {
  specificity: number;
  validate: ValidateFunction | undefined;
}

interface Match {
  type: string;
  charset: string | undefined;
  validate: ValidateFunction | undefined;
}

type MatchMedia = (header: unknown) => Match | undefined;

export function compileRequestMedia(
  body: OperationDeclarations['requestBody'],
  compile: (schema: SchemaEntry) => ValidateFunction,
): MatchMedia {
  const declarations: Declaration[] = [];
  for (const [name, media] of body?.content ?? []) {
    const parsed = parseMediaType(name);
    if (!parsed) {
      throw new TypeError(`Invalid request media type ${name}`);
    }
    // Charset affects decoding, not schema selection.
    parsed.parameters.delete('charset');
    const duplicate = declarations.some(
      (entry) =>
        entry.type === parsed.type &&
        entry.parameters.size === parsed.parameters.size &&
        hasParameters(entry.parameters, parsed.parameters),
    );
    if (duplicate) {
      throw new TypeError(`Duplicate request media type ${name}`);
    }
    const specificity = resolveSpecificity(parsed.type);
    const validate = media.schema && compile(media.schema);
    declarations.push({ ...parsed, specificity, validate });
  }
  declarations.sort(
    (a, b) => b.specificity - a.specificity || b.parameters.size - a.parameters.size,
  );

  return function matchMedia(header) {
    const actual = parseMediaType(header);
    if (!actual || actual.type.includes('*')) {
      return undefined;
    }
    const family = actual.type.slice(0, actual.type.indexOf('/'));
    for (const entry of declarations) {
      if (entry.type !== actual.type && entry.type !== family + '/*' && entry.type !== '*/*') {
        continue;
      }
      if (hasParameters(actual.parameters, entry.parameters)) {
        return {
          type: actual.type,
          charset: actual.parameters.get('charset'),
          validate: entry.validate,
        };
      }
    }
    return undefined;
  };
}

function resolveSpecificity(type: string): number {
  if (type === '*/*') {
    return 0;
  }
  if (!type.includes('*')) {
    return 2;
  }
  if (type.indexOf('*') === type.length - 1 && type.endsWith('/*')) {
    return 1;
  }
  throw new TypeError(`Invalid request media range ${type}`);
}

function hasParameters(actual: Map<string, string>, required: Map<string, string>): boolean {
  for (const [name, value] of required) {
    if (actual.get(name) !== value) {
      return false;
    }
  }
  return true;
}

const token = /[a-z0-9!#$%&'*+.^_`|~-]+/.source;
const optionalWhitespace = /[ \t]*/.source;
const separator = `${optionalWhitespace};${optionalWhitespace}`;
const quotedText = /[^"\\\r\n]/.source;
const quotedPair = /\\[^\r\n]/.source;
const quotedString = `"(?:${quotedText}|${quotedPair})*"`;

const mediaTypePattern = new RegExp(`^${token}/${token}`, 'i');
const parameterPattern = new RegExp(
  `^${separator}(?<name>${token})=${optionalWhitespace}(?<value>${token}|${quotedString})`,
  'i',
);

function parseMediaType(value: unknown): MediaType | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const input = value.trim();
  const essence = mediaTypePattern.exec(input);
  if (!essence) {
    return undefined;
  }

  const type = essence[0].toLowerCase();
  const parameters = new Map<string, string>();
  let remaining = input.slice(type.length);
  while (remaining.length > 0) {
    const match = parameterPattern.exec(remaining);
    if (match?.groups?.name === undefined || match.groups.value === undefined) {
      return undefined;
    }
    const name = match.groups.name.toLowerCase();
    if (parameters.has(name)) {
      return undefined;
    }
    const decoded = decodeParameterValue(match.groups.value);
    parameters.set(name, decoded);
    remaining = remaining.slice(match[0].length);
  }
  return { type, parameters };
}

function decodeParameterValue(value: string): string {
  if (!value.startsWith('"')) {
    return value;
  }
  const unquoted = value.slice(1, -1);
  return unquoted.replace(/\\(.)/g, '$1');
}
