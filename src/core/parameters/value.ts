import type { ValidationIssue } from '../errors.ts';
import type { SchemaCheck, SchemaResult } from '../schema/compiler.ts';

export interface ParameterCheck {
  readonly validate: SchemaCheck | undefined;
  readonly required: boolean;
  readonly json: boolean;
}

export function validateValue(
  check: ParameterCheck,
  input: unknown,
  target: { location: 'header' | 'path' | 'query' | 'cookie'; pointer: string },
  issues: ValidationIssue[],
): SchemaResult {
  const { json, validate } = check;
  const { location, pointer } = target;
  if (input === undefined) {
    issues.push({ in: location, path: pointer, code: 'required', message: 'Missing parameter' });
    return { ok: false };
  }

  let value: unknown = input;
  if (json && typeof input === 'string') {
    try {
      value = JSON.parse(input) as unknown;
    } catch {
      issues.push({
        in: location,
        path: pointer,
        code: 'malformed_json',
        message: 'Invalid JSON parameter',
      });
      return { ok: false };
    }
  }

  return validate ? validate(value, target, issues) : { ok: true, value };
}
