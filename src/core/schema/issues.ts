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
      message: formatSchemaIssue(keyword, params),
      params: structuredClone(params),
    });
  }
}

function formatSchemaIssue(keyword: string, params: Readonly<Record<string, unknown>>): string {
  const { allowedValues, limit, type } = params;
  switch (keyword) {
    case 'enum':
      return formatAllowedValues(allowedValues);
    case 'const':
      return `Expected ${displayValue(params.allowedValue)}`;
    case 'type':
      return `Expected type ${Array.isArray(type) ? type.join(' or ') : String(type)}`;
    case 'format':
      return `Expected format ${String(params.format)}`;
    case 'pattern':
      return `Expected a match for ${String(params.pattern)}`;
    case 'required':
      return `Missing required property ${String(params.missingProperty)}`;
    case 'additionalProperties':
    case 'unevaluatedProperties':
      return 'Unexpected property';
    case 'minimum':
    case 'maximum':
    case 'exclusiveMinimum':
    case 'exclusiveMaximum':
      return `Expected a number ${String(params.comparison)} ${String(limit)}`;
    case 'multipleOf':
      return `Expected a multiple of ${String(params.multipleOf)}`;
    case 'minLength':
    case 'maxLength':
      return `Expected ${bound(keyword, limit)} characters`;
    case 'minItems':
    case 'maxItems':
      return `Expected ${bound(keyword, limit)} items`;
    case 'minProperties':
    case 'maxProperties':
      return `Expected ${bound(keyword, limit)} properties`;
    case 'uniqueItems':
      return 'Expected unique items';
    case 'oneOf':
      return 'Expected exactly one matching schema';
    case 'anyOf':
      return 'Expected at least one matching schema';
    case 'readOnly':
      return 'Read-only property is not allowed in requests';
    case 'writeOnly':
      return 'Write-only property is not allowed in responses';
    default:
      return `Value failed the ${keyword} constraint`;
  }
}

function bound(keyword: string, limit: unknown): string {
  const direction = keyword.startsWith('min') ? 'at least' : 'at most';
  return `${direction} ${String(limit)}`;
}

function formatAllowedValues(values: unknown): string {
  if (!Array.isArray(values)) {
    return 'Expected an allowed value';
  }

  const choices = values.map(displayValue);
  return `Expected one of ${choices.join(', ')}`;
}

function displayValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}
