import type { Content } from '../operations.ts';
import type { CompileSchema, SchemaCheck } from '../schema/compiler.ts';
import type { HeaderValues } from '../types.ts';

const mediaTypeName = /[a-z0-9][a-z0-9!#$&^_.+-]*/.source;
const jsonSuffix = new RegExp(String.raw`^${mediaTypeName}/${mediaTypeName}\+json$`);

export function isJson(type: string): boolean {
  return type === 'application/json' || jsonSuffix.test(type);
}

interface MediaType {
  type: string;
  parameters: Map<string, string>;
}

interface Declaration extends MediaType {
  specificity: number;
  validate: SchemaCheck | undefined;
}

interface Match {
  type: string;
  charset: string | undefined;
  validate: SchemaCheck | undefined;
}

type MatchMedia = (header: HeaderValues[string]) => Match | undefined;

export function compileMedia(content: Content | undefined, compile: CompileSchema): MatchMedia {
  const declarations = compileDeclarations(content, compile);

  return function matchMedia(header) {
    if (header === undefined || (typeof header !== 'string' && header.length !== 1)) {
      return undefined;
    }

    const line = typeof header === 'string' ? header : header[0];
    const actual = parseMediaType(line);
    if (!actual || actual.type.includes('*')) {
      return undefined;
    }

    const { type, parameters } = actual;
    const family = type.slice(0, type.indexOf('/'));
    for (const entry of declarations) {
      const isTypeCovered =
        entry.type === type || entry.type === family + '/*' || entry.type === '*/*';
      if (isTypeCovered && hasParameters(parameters, entry.parameters)) {
        return {
          type,
          charset: parameters.get('charset'),
          validate: entry.validate,
        };
      }
    }

    return undefined;
  };
}

// Sorted most specific first: exact types, then ranges such as `text/*`, then
// `*/*`. More parameters break a tie.
function compileDeclarations(content: Content | undefined, compile: CompileSchema): Declaration[] {
  const declarations: Declaration[] = [];
  for (const [name, media] of content ?? []) {
    const parsed = parseMediaType(name);
    if (!parsed) {
      throw new TypeError(`Invalid media type ${name}`);
    }

    const { type, parameters } = parsed;
    // Charset affects decoding, not schema selection.
    parameters.delete('charset');
    const duplicate = declarations.some(
      (entry) =>
        entry.type === type &&
        entry.parameters.size === parameters.size &&
        hasParameters(entry.parameters, parameters),
    );
    if (duplicate) {
      throw new TypeError(`Duplicate media type ${name}`);
    }

    const specificity = resolveSpecificity(type);
    const validate = media.schema ? compile(media.schema) : undefined;
    declarations.push({ ...parsed, specificity, validate });
  }

  declarations.sort(
    (a, b) => b.specificity - a.specificity || b.parameters.size - a.parameters.size,
  );
  return declarations;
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

  throw new TypeError(`Invalid media range ${type}`);
}

function hasParameters(actual: Map<string, string>, required: Map<string, string>): boolean {
  for (const [name, value] of required) {
    if (actual.get(name) !== value) {
      return false;
    }
  }
  return true;
}

export function parseParameterMediaType(name: string): string {
  const parsed = parseMediaType(name);
  if (!parsed) {
    throw new TypeError(`Invalid parameter media type ${name}`);
  }

  const { type, parameters } = parsed;
  for (const key of parameters.keys()) {
    if (key !== 'charset') {
      throw new TypeError(`Unsupported media type parameter in ${name}`);
    }
  }
  return type;
}

const token = /[a-z0-9!#$%&'*+.^_`|~-]+/.source;
const optionalWhitespace = /[ \t]*/.source;
const separator = `${optionalWhitespace};${optionalWhitespace}`;
const quotedText = /[^"\\\r\n]/.source;
const quotedPair = /\\[^\r\n]/.source;
const quotedString = `"(?:${quotedText}|${quotedPair})*"`;

const mediaTypePattern = new RegExp(`^${token}/${token}`, 'i');
const parameter = `(?<name>${token})=${optionalWhitespace}(?<value>${token}|${quotedString})`;
// RFC 9110 section 5.6.6 allows a separator without a parameter, such as a trailing `;`.
const parameterPattern = new RegExp(`^${separator}(?:${parameter})?`, 'i');

function parseMediaType(value: string | undefined): MediaType | undefined {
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
    if (!match) {
      return undefined;
    }

    remaining = remaining.slice(match[0].length);
    if (match.groups?.name === undefined || match.groups.value === undefined) {
      continue;
    }

    const name = match.groups.name.toLowerCase();
    if (parameters.has(name)) {
      return undefined;
    }

    const decoded = decodeParameterValue(match.groups.value);
    parameters.set(name, decoded);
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
