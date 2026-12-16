import type { OpenApiDocument, Validator, ValidatorOptions } from './types.ts';

/**
 * Loads an OpenAPI 3.0 or 3.1 document, checks it, and compiles every
 * validator before resolving. A broken document rejects here, not on the
 * first request. Neither `spec` nor `options` is modified.
 *
 * Not implemented yet: it always rejects. The parity plan builds it in
 * phases 2 and 3.
 */
export function createValidator(
  _spec: OpenApiDocument,
  _options: ValidatorOptions = {},
): Promise<Validator> {
  return Promise.reject(new Error('createValidator is not implemented yet'));
}
