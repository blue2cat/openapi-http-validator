import type { ValidateFunction } from 'ajv/dist/2020.js';

import type { ValidationIssue } from './errors.ts';
import { appendPointer } from './json-pointer.ts';
import { parseParameterObject } from './parameter-object.ts';
import type { HeaderValues } from './types.ts';
import { collectSchemaIssues } from './validation.ts';

export interface SimpleCheck {
  readonly kind: 'scalar' | 'array' | 'object';
  readonly validate: ValidateFunction;
  readonly required: boolean;
  readonly explode: boolean;
}

interface SimpleParameters {
  readonly location: 'path' | 'header';
  readonly checks: ReadonlyMap<string, SimpleCheck>;
  readonly raw: HeaderValues;
  readonly decoded?: Readonly<Record<string, string>>;
  readonly allErrors: boolean;
}

export function validateSimple(
  { location, checks, raw, decoded, allErrors }: SimpleParameters,
  issues: ValidationIssue[],
): Record<string, unknown> {
  const values: Record<string, unknown> = { ...(decoded ?? raw) };
  for (const [name, check] of checks) {
    // Arrays and objects split on raw separators, so an encoded comma stays in its item.
    const source = check.kind === 'scalar' ? (decoded ?? raw) : raw;
    const input = Object.hasOwn(source, name) ? source[name] : undefined;
    if (input === undefined && !check.required) {
      continue;
    }
    const pointer = appendPointer('', name);
    const parsed = parseSimple(input, check, location);
    if (!parsed.ok) {
      issues.push({
        in: location,
        path: pointer,
        code: 'type',
        message: 'Invalid simple parameter',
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

function parseSimple(
  input: HeaderValues[string],
  check: SimpleCheck,
  location: 'path' | 'header',
): { ok: true; value: unknown } | { ok: false } {
  if (input === undefined) {
    return { ok: true, value: undefined };
  }
  const raw = typeof input === 'string' ? input : input.join(', ');
  if (check.kind === 'scalar') {
    return { ok: true, value: raw };
  }

  const parts = raw.split(',');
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
