import type { OpenApiDocument, Validator, ValidatorOptions } from './types.ts';

/**
 * Checks an OpenAPI 3.0 or 3.1 document and compiles every validator, so a
 * broken document rejects here rather than on the first request. Doesn't
 * modify `spec` or `options`. Not implemented yet: always rejects.
 */
export function createValidator(
  _spec: OpenApiDocument,
  _options: ValidatorOptions = {},
): Promise<Validator> {
  return Promise.reject(new Error('createValidator is not implemented yet'));
}
