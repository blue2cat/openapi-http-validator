import type { ValidateFunction } from 'ajv/dist/2020.js';

import type { ValidationIssue } from '../errors.ts';
import { collectSchemaIssues } from '../schema/issues.ts';

export interface ParameterCheck {
  readonly validate: ValidateFunction | undefined;
  readonly required: boolean;
  readonly json: boolean;
}

export function validateValue(
  check: ParameterCheck,
  input: unknown,
  target: { location: 'header' | 'path' | 'query' | 'cookie'; pointer: string },
  issues: ValidationIssue[],
): { ok: true; value: unknown } | { ok: false } {
  const { json, validate } = check;
  const { location, pointer } = target;
  const parameter = { value: input };
  if (input === undefined) {
    issues.push({ in: location, path: pointer, code: 'required', message: 'Missing parameter' });
    return { ok: false };
  }

  if (json && typeof input === 'string') {
    try {
      parameter.value = JSON.parse(input) as unknown;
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

  if (validate && !validate(parameter)) {
    collectSchemaIssues(issues, validate, location, pointer);
    return { ok: false };
  }

  return { ok: true, value: parameter.value };
}
