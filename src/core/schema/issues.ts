import type { ErrorObject, ValidateFunction } from 'ajv/dist/2020.js';

import type { ValidationIssue } from '../errors.ts';
import { appendPointer } from '../json-pointer.ts';

export function errorProperty(error: ErrorObject): unknown {
  return (
    error.params.missingProperty ??
    error.params.additionalProperty ??
    error.params.unevaluatedProperty
  );
}

export function collectSchemaIssues(
  issues: ValidationIssue[],
  validate: ValidateFunction,
  location: 'body' | 'path' | 'header' | 'query' | 'cookie' | 'response',
  prefix: string,
): void {
  for (const error of validate.errors ?? []) {
    // compileValue wraps each value in `{ value }`, so drop that first token.
    let path = prefix + error.instancePath.slice('/value'.length);
    const property: unknown =
      errorProperty(error) ?? error.params.propertyName ?? error.propertyName;
    if (typeof property === 'string' && error.instancePath !== '') {
      path = appendPointer(path, property);
    }

    issues.push({
      in: location,
      path,
      code: error.keyword,
      message: 'Value failed schema validation',
    });
  }
}
