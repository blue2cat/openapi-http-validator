import type { ValidationIssue } from '../errors.ts';
import { decodeCookie, parseCookieFields } from '../http/cookies.ts';
import { appendPointer } from '../json-pointer.ts';
import type { SchemaResult } from '../schema/compiler.ts';
import type { HeaderValues, HttpRequest } from '../types.ts';
import { parseParameterObject } from './object.ts';
import { type ParameterCheck, validateValue } from './value.ts';

export interface FieldCheck extends ParameterCheck {
  readonly style: 'form' | 'deepObject' | 'spaceDelimited' | 'pipeDelimited';
  readonly kind: 'scalar' | 'array' | 'object';
  readonly properties: ReadonlySet<string>;
  readonly additional: boolean;
  readonly explode: boolean;
  readonly allowEmpty: boolean;
  readonly allowReserved: boolean;
  /** Validated in place of an omitted query parameter. */
  readonly defaultValue: unknown;
}

type Fields = Map<string, string[]>;
type ValidateQuery = (
  raw: string | undefined,
  issues: ValidationIssue[],
) => Record<string, unknown>;

export function compileQuery(
  checks: ReadonlyMap<string, FieldCheck>,
  apiKeys: ReadonlySet<string>,
  options: { allowUnknown: boolean; allErrors: boolean },
): ValidateQuery {
  const validate = compileFields(checks, apiKeys, { ...options, location: 'query' });
  return (raw = '', issues) => validate(parseFields(raw), issues);
}

type ValidateCookies = (
  cookies: HttpRequest['cookies'],
  header: HeaderValues[string],
  issues: ValidationIssue[],
) => Record<string, unknown>;

export function compileCookies(
  checks: ReadonlyMap<string, FieldCheck>,
  apiKeys: ReadonlySet<string>,
  allErrors: boolean,
): ValidateCookies {
  if (!checks.size) {
    return (cookies) => ({ ...cookies });
  }

  const validate = compileFields(checks, apiKeys, {
    location: 'cookie',
    allowUnknown: true,
    allErrors,
  });
  return (cookies, header, issues) => {
    const fields = collectCookieFields(cookies, header);
    return validate(fields, issues);
  };
}

// Framework values (including verified signed cookies) take precedence. A raw
// header value that decodes to the same value keeps its encoded delimiters
// and repetitions.
function collectCookieFields(
  cookies: HttpRequest['cookies'],
  header: HeaderValues[string],
): Fields {
  const combined = typeof header === 'string' ? header : header?.join('; ');
  const raw = parseCookieFields(combined);
  const fields: Fields = new Map();
  for (const [name, value] of Object.entries(cookies ?? {})) {
    const values = raw.get(name);
    const first = values?.[0];
    if (values && first !== undefined && decodeCookie(first) === value) {
      fields.set(name, values);
    } else if (typeof value === 'string') {
      // Escape `%` so decoding gives back the framework's value.
      fields.set(name, [value.replaceAll('%', '%25')]);
    }
  }
  return fields;
}

function compileFields(
  checks: ReadonlyMap<string, FieldCheck>,
  apiKeys: ReadonlySet<string>,
  options: { location: 'query' | 'cookie'; allowUnknown: boolean; allErrors: boolean },
): (input: Fields, issues: ValidationIssue[]) => Record<string, unknown> {
  const { location } = options;
  const { owners, additionalOwner } = resolveFieldOwners(checks, location);
  const context: FieldContext = {
    ...options,
    checks,
    apiKeys,
    owners,
    additionalOwner,
    decodeValue: location === 'cookie' ? decodeCookie : decode,
  };

  return function validateFields(input, issues) {
    const grouped = groupFields(context, input, issues);
    if (!grouped) {
      return {};
    }

    const { owned, passthrough } = grouped;
    const declared = validateDeclaredFields(context, owned, issues);
    if (!declared) {
      return {};
    }

    const parameters = new Map([...passthrough, ...declared]);
    return Object.fromEntries(parameters);
  };
}

interface FieldContext {
  readonly location: 'query' | 'cookie';
  readonly allowUnknown: boolean;
  readonly allErrors: boolean;
  readonly checks: ReadonlyMap<string, FieldCheck>;
  readonly apiKeys: ReadonlySet<string>;
  /** The declared parameter that owns each field name. */
  readonly owners: ReadonlyMap<string, string>;
  /** The exploded object parameter that accepts undeclared fields. */
  readonly additionalOwner: string | undefined;
  readonly decodeValue: (raw: string) => string;
}

function resolveFieldOwners(
  checks: ReadonlyMap<string, FieldCheck>,
  location: FieldContext['location'],
): Pick<FieldContext, 'owners' | 'additionalOwner'> {
  const owners = new Map<string, string>();
  let additionalOwner: string | undefined;
  for (const [name, { style, kind, explode, properties, additional }] of checks) {
    if (style === 'deepObject') {
      continue;
    }

    const exploded = kind === 'object' && explode;
    const fields = exploded ? properties : [name];
    for (const field of fields) {
      if (owners.has(field)) {
        throw new TypeError(`Ambiguous ${location} field ${field}`);
      }

      owners.set(field, name);
    }

    if (exploded && additional) {
      if (additionalOwner !== undefined) {
        throw new TypeError('Multiple parameter objects accept additional properties');
      }

      additionalOwner = name;
    }
  }
  return { owners, additionalOwner };
}

interface GroupedFields {
  /** Fields keyed by the declared parameter that owns them. */
  readonly owned: ReadonlyMap<string, Fields>;
  /** Decoded values of undeclared fields that are allowed through. */
  readonly passthrough: ReadonlyMap<string, unknown>;
}

/** Returns undefined when an issue should stop validation. */
function groupFields(
  context: FieldContext,
  input: Fields,
  issues: ValidationIssue[],
): GroupedFields | undefined {
  const { location, allowUnknown, allErrors, checks, apiKeys, owners, decodeValue } = context;
  const owned = new Map<string, Fields>();
  const passthrough = new Map<string, unknown>();
  for (const [field, values] of input) {
    const isUnbracketedDeepObject = !owners.has(field) && checks.get(field)?.style === 'deepObject';
    if (isUnbracketedDeepObject) {
      issues.push({
        in: location,
        path: appendPointer('', field),
        code: 'type',
        message: 'Expected a bracketed query property',
      });
      if (!allErrors) {
        return undefined;
      }

      continue;
    }

    const owner = matchFieldOwner(context, field);
    if (owner) {
      const fields = owned.get(owner.name) ?? new Map<string, string[]>();
      fields.set(owner.property, values);
      owned.set(owner.name, fields);
      continue;
    }

    // A passthrough field must never supply a declared object's validated value.
    const allowPassthrough = allowUnknown || apiKeys.has(field);
    const shadowsObject = allowPassthrough && checks.has(field);
    if (allowPassthrough && !shadowsObject) {
      const value = location === 'cookie' ? values[0] : values.at(-1);
      passthrough.set(field, decodeValue(value ?? ''));
      continue;
    }

    issues.push({
      in: location,
      path: appendPointer('', field),
      code: shadowsObject ? 'type' : 'unknown_parameter',
      message: shadowsObject ? 'Expected separate object properties' : 'Undeclared query parameter',
    });
    if (!allErrors) {
      return undefined;
    }
  }
  return { owned, passthrough };
}

function matchFieldOwner(
  context: FieldContext,
  field: string,
): { name: string; property: string } | undefined {
  const { owners, apiKeys, checks, additionalOwner } = context;
  const exact = owners.get(field);
  if (exact !== undefined) {
    return { name: exact, property: field };
  }

  // API keys pass through instead of joining a deep or additional-properties object.
  if (apiKeys.has(field)) {
    return undefined;
  }

  const deep = matchDeepField(checks, field);
  if (deep) {
    return deep;
  }

  if (additionalOwner !== undefined) {
    return { name: additionalOwner, property: field };
  }

  return undefined;
}

/** Returns undefined when an issue should stop validation. */
function validateDeclaredFields(
  context: FieldContext,
  owned: ReadonlyMap<string, Fields>,
  issues: ValidationIssue[],
): Map<string, unknown> | undefined {
  const { location, allErrors, checks, decodeValue } = context;
  const parameters = new Map<string, unknown>();
  for (const [name, check] of checks) {
    const fields = owned.get(name);
    const pointer = appendPointer('', name);
    if (!fields && location === 'query' && check.defaultValue !== undefined) {
      const parameter = validateDefault(check, pointer, issues);
      if (parameter.ok) {
        parameters.set(name, parameter.value);
      } else if (!allErrors) {
        return undefined;
      }

      continue;
    }

    if (!fields && !check.required) {
      continue;
    }

    const parsed = fields ? parseParameter(check, fields, decodeValue) : undefined;
    if (parsed && !parsed.ok) {
      issues.push({ in: location, path: pointer, code: parsed.code, message: 'Invalid parameter' });
      if (!allErrors) {
        return undefined;
      }

      continue;
    }

    const parameter = validateValue(check, parsed?.value, { location, pointer }, issues);
    if (parameter.ok) {
      parameters.set(name, parameter.value);
    } else if (!allErrors) {
      return undefined;
    }
  }
  return parameters;
}

function validateDefault(
  { validate, defaultValue }: FieldCheck,
  pointer: string,
  issues: ValidationIssue[],
): SchemaResult {
  // Validation can change the value, so keep the declared default intact.
  const value: unknown = structuredClone(defaultValue);
  return validate ? validate(value, { location: 'query', pointer }, issues) : { ok: true, value };
}

function matchDeepField(
  checks: ReadonlyMap<string, FieldCheck>,
  field: string,
): { name: string; property: string } | undefined {
  if (!field.endsWith(']')) {
    return undefined;
  }

  const start = field.lastIndexOf('[');
  if (start < 1) {
    return undefined;
  }

  const name = field.slice(0, start);
  if (checks.get(name)?.style !== 'deepObject') {
    return undefined;
  }

  const property = field.slice(start + 1, -1);
  if (!property || property.includes(']')) {
    return undefined;
  }

  return { name, property };
}

function parseFields(raw: string): Fields {
  const fields: Fields = new Map();
  const query = raw.startsWith('?') ? raw.slice(1) : raw;
  for (const pair of query.split('&')) {
    if (!pair) {
      continue;
    }

    const index = pair.indexOf('=');
    const key = index < 0 ? pair : pair.slice(0, index);
    const name = decode(key);
    const value = index < 0 ? '' : pair.slice(index + 1);
    const values = fields.get(name) ?? [];
    values.push(value);
    fields.set(name, values);
  }
  return fields;
}

// Match URLSearchParams decoding in security checks, including '+' and malformed escapes.
function decode(raw: string): string {
  const field = new URLSearchParams('v=' + raw);
  return field.get('v') ?? '';
}

type Parsed =
  | { ok: true; value: unknown }
  | { ok: false; code: 'empty_value' | 'reserved_character' | 'type' };

const reserved = /[:/?#[\]@!$&'()*,;=]/;

function parseParameter(
  check: FieldCheck,
  fields: Fields,
  decodeValue: (raw: string) => string,
): Parsed {
  const { kind, explode } = check;
  if (kind === 'object' && explode) {
    const properties = new Map<string, unknown>();
    for (const [field, values] of fields) {
      const parsed = parseValues(check, values, decodeValue);
      if (!parsed.ok) {
        return parsed;
      }

      properties.set(field, parsed.value);
    }
    return { ok: true, value: Object.fromEntries(properties) };
  }

  const [values = []] = fields.values();
  return parseValues(check, values, decodeValue);
}

function parseValues(
  check: FieldCheck,
  values: string[],
  decodeValue: (raw: string) => string,
): Parsed {
  const { style, kind, explode, allowEmpty, allowReserved } = check;
  const repeated = kind === 'array' && explode;
  if (values.length > 1 && !repeated) {
    return { ok: false, code: 'type' };
  }

  if (!allowEmpty && values.includes('')) {
    return { ok: false, code: 'empty_value' };
  }

  const delimited = !explode && kind !== 'scalar';
  const [first = ''] = values;
  const parts = delimited ? splitValues(first, style) : values;
  if (!allowReserved && parts.some((part) => reserved.test(part))) {
    return { ok: false, code: 'reserved_character' };
  }

  const items = parts.map(decodeValue);
  if (kind === 'array') {
    return { ok: true, value: items };
  }

  if (kind !== 'object' || explode) {
    return { ok: true, value: items[0] };
  }

  return parseParameterObject(items);
}

function splitValues(raw: string, style: FieldCheck['style']): string[] {
  switch (style) {
    case 'spaceDelimited':
      return raw.split(/%20|[+ ]/);
    case 'pipeDelimited':
      return raw.split('|');
    case 'form':
    case 'deepObject':
    default:
      return raw.split(',');
  }
}
