import type { ValidateFunction } from 'ajv/dist/2020.js';

import type { ValidationIssue } from './errors.ts';
import { appendPointer } from './json-pointer.ts';
import { parseParameterObject } from './parameter-object.ts';
import { collectSchemaIssues } from './validation.ts';

export interface QueryCheck {
  readonly style: 'form' | 'deepObject' | 'spaceDelimited' | 'pipeDelimited';
  readonly kind: 'scalar' | 'array' | 'object';
  readonly properties: ReadonlySet<string>;
  readonly additional: boolean;
  readonly validate: ValidateFunction;
  readonly required: boolean;
  readonly explode: boolean;
  readonly allowEmpty: boolean;
  readonly allowReserved: boolean;
}

type Fields = Map<string, string[]>;
type ValidateQuery = (
  raw: string | undefined,
  issues: ValidationIssue[],
) => Record<string, unknown>;

export function compileQuery(
  checks: ReadonlyMap<string, QueryCheck>,
  apiKeys: ReadonlySet<string>,
  options: { allowUnknown: boolean; allErrors: boolean },
): ValidateQuery {
  const owners = new Map<string, string>();
  let additionalOwner: string | undefined;
  for (const [name, check] of checks) {
    if (check.style === 'deepObject') {
      continue;
    }
    const exploded = check.kind === 'object' && check.explode;
    const fields = exploded ? check.properties : [name];
    for (const field of fields) {
      if (owners.has(field)) {
        throw new TypeError(`Ambiguous query field ${field}`);
      }
      owners.set(field, name);
    }
    if (exploded && check.additional) {
      if (additionalOwner !== undefined) {
        throw new TypeError('Multiple query objects accept additional properties');
      }
      additionalOwner = name;
    }
  }

  return function validateQuery(raw = '', issues) {
    const parameters = new Map<string, unknown>();
    const inputs = new Map<string, Fields>();
    for (const [field, values] of parseFields(raw)) {
      const exact = owners.get(field);
      const isCredential = apiKeys.has(field);
      if (exact === undefined && checks.get(field)?.style === 'deepObject') {
        issues.push({
          in: 'query',
          path: appendPointer('', field),
          code: 'type',
          message: 'Expected a bracketed query property',
        });
        if (!options.allErrors) {
          return {};
        }
        continue;
      }
      const deep = exact === undefined && !isCredential ? matchDeepField(checks, field) : undefined;
      const fallback = isCredential ? undefined : additionalOwner;
      const name = exact ?? deep?.name ?? fallback;
      if (name !== undefined) {
        const fields = inputs.get(name) ?? new Map<string, string[]>();
        fields.set(deep?.property ?? field, values);
        inputs.set(name, fields);
        continue;
      }
      if (options.allowUnknown || isCredential) {
        parameters.set(field, decode(values.at(-1) ?? ''));
        continue;
      }
      issues.push({
        in: 'query',
        path: appendPointer('', field),
        code: 'unknown_parameter',
        message: 'Undeclared query parameter',
      });
      if (!options.allErrors) {
        return {};
      }
    }

    for (const [name, check] of checks) {
      const fields = inputs.get(name);
      if (!fields && !check.required) {
        continue;
      }
      const pointer = appendPointer('', name);
      const parsed = fields && parseParameter(check, fields);
      if (parsed && !parsed.ok) {
        issues.push({
          in: 'query',
          path: pointer,
          code: parsed.code,
          message: 'Invalid query parameter',
        });
      } else {
        const parameter = { value: parsed?.value };
        if (check.validate(parameter)) {
          parameters.set(name, parameter.value);
          continue;
        }
        collectSchemaIssues(issues, check.validate, 'query', pointer);
      }
      if (!options.allErrors) {
        return {};
      }
    }
    return Object.fromEntries(parameters);
  };
}

function matchDeepField(
  checks: ReadonlyMap<string, QueryCheck>,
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

function parseParameter(check: QueryCheck, fields: Fields): Parsed {
  if (check.kind === 'object' && check.explode) {
    const properties = new Map<string, unknown>();
    for (const [field, values] of fields) {
      const parsed = parseValues(check, values);
      if (!parsed.ok) {
        return parsed;
      }
      properties.set(field, parsed.value);
    }
    return { ok: true, value: Object.fromEntries(properties) };
  }

  const [values = []] = fields.values();
  return parseValues(check, values);
}

function parseValues(check: QueryCheck, values: string[]): Parsed {
  const repeated = check.kind === 'array' && check.explode;
  if (values.length > 1 && !repeated) {
    return { ok: false, code: 'type' };
  }
  if (!check.allowEmpty && values.includes('')) {
    return { ok: false, code: 'empty_value' };
  }
  const delimited = !check.explode && check.kind !== 'scalar';
  const [first = ''] = values;
  const parts = delimited ? splitValues(first, check.style) : values;
  if (!check.allowReserved && parts.some((part) => reserved.test(part))) {
    return { ok: false, code: 'reserved_character' };
  }

  const items = parts.map(decode);
  if (check.kind === 'array') {
    return { ok: true, value: items };
  }
  if (check.kind !== 'object' || check.explode) {
    return { ok: true, value: items[0] };
  }

  return parseParameterObject(items);
}

function splitValues(raw: string, style: QueryCheck['style']): string[] {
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
