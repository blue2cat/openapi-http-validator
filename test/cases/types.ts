import type { RequestValues, ValidationIssue, ValidatorOptions } from '../../src/index.ts';

export const runnerNames = ['core', 'eov-express4', 'eov-express5'] as const;
export type RunnerName = (typeof runnerNames)[number];

/** One behavior, run on EOV, the core and every adapter. */
export interface Case {
  /** Stable and unique: the key in `test/parity/ledger.json`. Name it by behavior. */
  readonly id: string;
  /** The EOV test it comes from, exactly as listed in `test/parity/eov-tests.json`. */
  readonly from: string;
  /** Path under `test/fixtures/`, e.g. `eov/resources/path.params.yaml`. */
  readonly spec: string;
  /** In this project's names. The EOV runners translate them. */
  readonly options?: ValidatorOptions;
  readonly request: CaseRequest;
  /** What the handler sends after a valid request. Default: status 200, no body. */
  readonly respond?: CaseResponse;
  readonly expect: Expectation;
  /** Run only on these runners, e.g. Express only. Default: all. */
  readonly runners?: readonly RunnerName[];
  /** Set when we differ from EOV on purpose. The EOV runners check `eov` instead of `expect`. */
  readonly differs?: { readonly reason: string; readonly eov: Expectation };
}

export interface CaseRequest {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
  /** Path and query string, percent-encoded as sent, e.g. `/v1/pets?limit=10`. */
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** Sent as JSON, with `content-type: application/json` unless `headers` sets one. */
  readonly json?: unknown;
  /** Sent as is. Set `content-type` in `headers`. */
  readonly body?: string;
}

export interface CaseResponse {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  /** Sent with `res.json()`. */
  readonly body?: unknown;
}

export type ExpectedIssue = Pick<ValidationIssue, 'in' | 'path' | 'code'>;

export interface Expectation {
  readonly status: number;
  /** Compared in any order, but all of them and nothing else. Omitted means none. */
  readonly issues?: readonly ExpectedIssue[];
  /**
   * What the handler receives. Each part given must match exactly, except
   * `headers`, where only the headers named are checked.
   */
  readonly validated?: Partial<RequestValues>;
  /** Response headers that must be present, with lower-case names, e.g. `allow`. */
  readonly headers?: Readonly<Record<string, string>>;
  /** The response body the client receives. Checked only when given. */
  readonly body?: unknown;
}
