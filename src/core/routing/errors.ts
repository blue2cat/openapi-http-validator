import { ValidationError } from '../errors.ts';

/** Why no operation matched. The validator turns these into HTTP errors. */
export type RoutingFailure =
  | { readonly kind: 'not_found' }
  | {
      readonly kind: 'method_not_allowed';
      /** Upper-case methods the path does document. */
      readonly allow: readonly string[];
    }
  | { readonly kind: 'malformed_path'; readonly message: string };

export function createRoutingError(failure: RoutingFailure): ValidationError {
  switch (failure.kind) {
    case 'not_found':
      return new ValidationError(404, [
        { in: 'path', path: '', code: 'not_found', message: 'Unknown path' },
      ]);
    case 'method_not_allowed': {
      const issue = {
        in: 'method',
        path: '',
        code: 'method_not_allowed',
        message: 'Undocumented method',
      } as const;
      const headers = { Allow: failure.allow.join(', ') };
      return new ValidationError(405, [issue], { headers });
    }
    case 'malformed_path':
      return new ValidationError(400, [
        { in: 'path', path: '', code: 'malformed_uri', message: failure.message },
      ]);
    default:
      throw new TypeError('Unknown routing failure');
  }
}
