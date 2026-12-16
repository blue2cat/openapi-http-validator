import { name, version } from '../../package.json' with { type: 'json' };

/**
 * The part of the HTTP message where a validation issue was found. `method`
 * is for a method the path doesn't document (405); `response` is for the
 * response body.
 */
export type IssueLocation = 'method' | 'path' | 'query' | 'header' | 'cookie' | 'body' | 'response';

/** One reason a request or response failed validation. */
export interface ValidationIssue {
  /** The part of the message that failed. */
  readonly in: IssueLocation;
  /**
   * JSON Pointer to the failing value within that part, e.g. `/items/0/name`
   * in a body, or `/limit` in the query. Empty for the whole part.
   */
  readonly path: string;
  /**
   * Stable, machine-readable reason. Match on this, not on `message`.
   *
   * When a schema rejects a value, it's the JSON Schema keyword that failed,
   * e.g. `type`, `required` or `format`. Other codes so far:
   * - `not_found` (404) and `method_not_allowed` (405)
   * - `unsupported_media_type` (415)
   * - `unknown_parameter`, `empty_value` and `reserved_characters` (400)
   * - `unauthorized` (401) and `forbidden` (403)
   * - `no_response_schema` (500)
   */
  readonly code: string;
  /** Human-readable explanation. The wording may change in any release. */
  readonly message: string;
}

/** Optional details for a {@link ValidationError}. */
export interface ValidationErrorOptions {
  /** Replaces the message summarized from the first issue. */
  readonly message?: string;
  /** Headers the response should carry, e.g. `Allow` on a 405. */
  readonly headers?: Readonly<Record<string, string>>;
}

// Symbol.for returns the same symbol in every copy of this package, so an
// error created by the CJS build is recognized by the ESM build and vice
// versa. Plain `instanceof` can't do that when an app loads both copies.
// The key includes the exact version: copies from different releases must
// not narrow each other's errors to their own, possibly different, class.
const BRAND = Symbol.for(`${name}@${version}.ValidationError`);

/** Thrown, or returned, when a request or response does not match the OpenAPI document. */
export class ValidationError extends Error {
  static override [Symbol.hasInstance](value: unknown): boolean {
    // Keep normal instanceof semantics for subclasses.
    if (this !== ValidationError) return Function.prototype[Symbol.hasInstance].call(this, value);
    return isValidationError(value);
  }

  override readonly name: string = 'ValidationError';
  /**
   * HTTP status to respond with. For a request: 400, 401, 403, 404, 405, 413
   * or 415. For a response: 500.
   */
  readonly status: number;
  readonly issues: readonly ValidationIssue[];
  /**
   * Headers the response should carry, e.g. `Allow` on a 405. Express's
   * default error handler sends `err.headers` as-is.
   */
  readonly headers: Readonly<Record<string, string>> | undefined;

  constructor(
    status: number,
    issues: readonly ValidationIssue[],
    options: ValidationErrorOptions = {},
  ) {
    super(options.message ?? summarize(issues));
    this.status = status;
    this.issues = issues;
    this.headers = options.headers;
    Object.defineProperty(this, BRAND, { value: true });
  }
}

/** True for any ValidationError, including one created by another copy of this package. */
export function isValidationError(value: unknown): value is ValidationError {
  return typeof value === 'object' && value !== null && BRAND in value && value[BRAND] === true;
}

function summarize(issues: readonly ValidationIssue[]): string {
  const [first] = issues;
  if (!first) return 'Validation failed';
  const more = issues.length > 1 ? ` (and ${issues.length - 1} more)` : '';
  return `${first.in}${first.path}: ${first.message}${more}`;
}
