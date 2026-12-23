import type { ErrorObject, ValidateFunction } from 'ajv/dist/2020.js';

import type { IssueLocation, ValidationIssue } from '../errors.ts';
import { appendPointer } from '../json-pointer.ts';

/** Where a checked value sits in the request or response. */
export interface SchemaTarget {
  readonly location: Exclude<IssueLocation, 'method'>;
  readonly pointer: string;
}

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
  { location, pointer }: SchemaTarget,
): void {
  for (const error of validate.errors ?? []) {
    const { instancePath, keyword, params, propertyName } = error;
    // compileValue wraps each value in `{ value }`, so drop that first token.
    let path = pointer + instancePath.slice('/value'.length);
    const property: unknown = errorProperty(error) ?? params.propertyName ?? propertyName;
    if (typeof property === 'string' && instancePath !== '') {
      path = appendPointer(path, property);
    }

    issues.push({
      in: location,
      path,
      code: keyword,
      message: 'Value failed schema validation',
    });
  }
}
