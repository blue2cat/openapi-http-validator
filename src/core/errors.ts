import { name, version } from '../../package.json' with { type: 'json' };

/** The part of the HTTP message where a validation issue was found. */
export type IssueLocation = 'path' | 'query' | 'header' | 'cookie' | 'body' | 'response';

/** One reason a request or response failed validation. */
export interface ValidationIssue {
  /** The part of the message that failed. */
  readonly in: IssueLocation;
  /** JSON Pointer to the failing value within that part, e.g. `/items/0/name`. Empty for the whole part. */
  readonly path: string;
  /** Stable, machine-readable reason, e.g. `type`, `required` or `format`. Match on this, not on `message`. */
  readonly code: string;
  /** Human-readable explanation. The wording may change in any release. */
  readonly message: string;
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
  /** HTTP status to respond with: 400 for request issues, 500 for response issues. */
  readonly status: number;
  readonly issues: readonly ValidationIssue[];

  constructor(status: number, issues: readonly ValidationIssue[], message?: string) {
    super(message ?? summarize(issues));
    this.status = status;
    this.issues = issues;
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
