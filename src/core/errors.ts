import { name, version } from '../../package.json' with { type: 'json' };

/** `method` is for an undocumented method (405); `response` is for response status, media type and body. */
export type IssueLocation = 'method' | 'path' | 'query' | 'header' | 'cookie' | 'body' | 'response';

export interface ValidationIssue {
  readonly in: IssueLocation;
  /** JSON Pointer within that part, e.g. `/items/0/name` or `/limit`. Empty for the whole part. */
  readonly path: string;
  /**
   * Stable reason to match on, unlike `message`. For a schema failure, the
   * JSON Schema keyword, e.g. `type` or `required`. Otherwise `not_found`,
   * `method_not_allowed`, `unsupported_media_type`, `unknown_parameter`,
   * `empty_value`, `reserved_character`, `unauthorized`, `forbidden`, `unexpected_body` or
   * `no_response_schema`.
   */
  readonly code: string;
  /** Details for schema failures, such as allowedValues, limit or format. */
  readonly params?: Readonly<Record<string, unknown>>;
  /** Human-readable explanation. The wording may change in any release. */
  readonly message: string;
}

export interface ValidationErrorOptions {
  /** Replaces the message summarized from the first issue. */
  readonly message?: string;
  /** Headers the response should carry, e.g. `Allow` on a 405. */
  readonly headers?: Readonly<Record<string, string>>;
}

// Symbol.for is shared by the ESM and CJS copies, so each recognizes the
// other's errors. The version is in the key because another release may differ.
const BRAND = Symbol.for(`${name}@${version}.ValidationError`);

/** Thrown, or returned, when a request or response does not match the OpenAPI document. */
export class ValidationError extends Error {
  static override [Symbol.hasInstance](value: unknown): boolean {
    // Subclasses keep normal instanceof.
    if (this !== ValidationError) {
      return Function.prototype[Symbol.hasInstance].call(this, value);
    }

    return isValidationError(value);
  }

  override readonly name: string = 'ValidationError';
  /** HTTP status to respond with: 4xx for a request, 500 for a response. */
  readonly status: number;
  readonly issues: readonly ValidationIssue[];
  /** Response headers, e.g. `Allow` on a 405. Express's default error handler sends them. */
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
  if (!first) {
    return 'Validation failed';
  }

  const more = issues.length > 1 ? ` (and ${issues.length - 1} more)` : '';
  return `${first.in}${first.path}: ${first.message}${more}`;
}
