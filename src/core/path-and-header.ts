import type { ValidateFunction } from 'ajv/dist/2020.js';

import type { ValidationIssue } from './errors.ts';
import { appendPointer } from './json-pointer.ts';
import { parseParameterObject } from './parameter-object.ts';
import type { HeaderValues } from './types.ts';
import { collectSchemaIssues } from './validation.ts';

export interface PathOrHeaderCheck {
  readonly style: 'simple' | 'label' | 'matrix';
  readonly kind: 'scalar' | 'array' | 'object';
  readonly validate: ValidateFunction;
  readonly required: boolean;
  readonly explode: boolean;
}

interface ParametersToValidate {
  readonly location: 'path' | 'header';
  readonly checks: ReadonlyMap<string, PathOrHeaderCheck>;
  readonly raw: HeaderValues;
  readonly decoded?: Readonly<Record<string, string>>;
  readonly allErrors: boolean;
}

export function validateParameters(
  { location, checks, raw, decoded, allErrors }: ParametersToValidate,
  issues: ValidationIssue[],
): Record<string, unknown> {
  const values: Record<string, unknown> = { ...(decoded ?? raw) };
  for (const [name, check] of checks) {
    // Arrays and objects split on raw separators, so an encoded comma stays in its item.
    const input = Object.hasOwn(raw, name) ? raw[name] : undefined;
    if (input === undefined && !check.required) {
      continue;
    }
    const pointer = appendPointer('', name);
    const parsed = parseParameter(input, check, { name, location, decoded: decoded?.[name] });
    if (!parsed.ok) {
      issues.push({
        in: location,
        path: pointer,
        code: 'type',
        message: 'Invalid parameter serialization',
      });
    } else {
      const parameter = { value: parsed.value };
      if (check.validate(parameter)) {
        values[name] = parameter.value;
        continue;
      }
      collectSchemaIssues(issues, check.validate, location, pointer);
    }
    if (!allErrors) {
      break;
    }
  }
  return values;
}

type Parsed = { ok: true; value: unknown } | { ok: false };

interface ParameterContext {
  name: string;
  location: 'path' | 'header';
  decoded: string | undefined;
}

function parseParameter(
  input: HeaderValues[string],
  check: PathOrHeaderCheck,
  context: ParameterContext,
): Parsed {
  if (input === undefined) {
    return { ok: true, value: undefined };
  }
  const raw = typeof input === 'string' ? input : input.join(', ');
  switch (check.style) {
    case 'simple':
      if (check.kind === 'scalar') {
        return { ok: true, value: context.decoded ?? raw };
      }
      return parseCollection(raw.split(','), check, context.location);
    case 'label': {
      if (!raw.startsWith('.')) {
        return { ok: false };
      }
      const value = raw.slice(1);
      if (check.kind === 'scalar') {
        return { ok: true, value: decodeURIComponent(value) };
      }
      const delimiter = check.explode ? '.' : ',';
      return parseCollection(value.split(delimiter), check, 'path');
    }
    case 'matrix':
      return parseMatrix(raw, check, context.name);
    default:
      throw new TypeError('Unsupported parameter style');
  }
}

function parseMatrix(raw: string, check: PathOrHeaderCheck, name: string): Parsed {
  if (!raw.startsWith(';')) {
    return { ok: false };
  }
  const value = raw.slice(1);
  const fields = value.split(';');
  if (check.kind === 'object' && check.explode) {
    return parseCollection(fields, check, 'path');
  }
  const repeated = check.kind === 'array' && check.explode;
  if (!repeated && fields.length !== 1) {
    return { ok: false };
  }
  const items: string[] = [];
  for (const field of fields) {
    const separator = field.indexOf('=');
    const key = separator < 0 ? field : field.slice(0, separator);
    if (decodeURIComponent(key) !== name) {
      return { ok: false };
    }
    const item = separator < 0 ? '' : field.slice(separator + 1);
    if (check.kind === 'scalar') {
      return { ok: true, value: decodeURIComponent(item) };
    }
    if (!repeated) {
      return parseCollection(item.split(','), check, 'path');
    }
    items.push(decodeURIComponent(item));
  }
  return { ok: true, value: items };
}

function parseCollection(
  parts: readonly string[],
  check: PathOrHeaderCheck,
  location: 'path' | 'header',
): Parsed {
  const items: string[] = [];
  for (const part of parts) {
    const field = location === 'header' ? part.trim() : part;
    if (check.kind === 'object' && check.explode) {
      const separator = field.indexOf('=');
      if (separator < 0) {
        return { ok: false };
      }
      items.push(field.slice(0, separator), field.slice(separator + 1));
    } else {
      items.push(field);
    }
  }
  // Routing already decoded the whole capture, and separators can't split an escape.
  const decoded = location === 'path' ? items.map(decodeURIComponent) : items;
  if (check.kind === 'array') {
    return { ok: true, value: decoded };
  }
  return parseParameterObject(decoded);
}
