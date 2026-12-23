import type {
  DocumentErrorCode,
  RequestValues,
  ValidationIssue,
  ValidatorOptions,
} from '../../src/index.ts';

/** Converts values of one `format` between strings and richer types. */
export interface SerDes {
  /** E.g. `date-time`. Applies only to `type: string` schemas. */
  readonly format: string;
  /** Turns a response value into a string, e.g. a `Date` into ISO 8601. Runs before validation. */
  readonly serialize?: (value: unknown) => string;
  /** Turns a request string into a richer value, e.g. a `Date`. Runs after validation. */
  readonly deserialize?: (value: string) => unknown;
}

export const expressRunners = ['express4', 'express5', 'eov-express4', 'eov-express5'] as const;
export const runnerNames = ['core', ...expressRunners] as const;
export type RunnerName = (typeof runnerNames)[number];

/** One behavior, run on EOV, the core and every adapter. */
export interface Case {
  /** Stable and unique: the key in `test/parity/ledger.json`. Name it by behavior. */
  readonly id: string;
  /** The EOV test it comes from, exactly as listed in `test/parity/eov-tests.json`. */
  readonly from: string;
  /** Path under `test/fixtures/`, e.g. `eov/resources/path.params.yaml`. */
  readonly spec: string;
  /** Expected compilation rejection on project runners. EOV still checks HTTP. */
  readonly startupError?: DocumentErrorCode;
  /** Reference extensions needed to load this document. */
  readonly requires?: 'componentMapInheritance' | 'slashlessPointers';
  /** Also check this portable exchange with Fetch and Hono. */
  readonly web?: boolean;
  readonly unsupported?: 'throwing-security-handler' | 'missing-security-handler';
  /** In this project's names; the EOV runners translate them. */
  readonly options?: ValidatorOptions & { readonly serDes?: readonly SerDes[] };
  /** First validate the same request with this Content-Type on the same validator. */
  readonly priorContentType?: string;
  /** Enable EOV’s opt-in discriminator validation for nested schemas. */
  readonly eovDiscriminator?: boolean;
  readonly request: CaseRequest;
  /** What the handler sends after a valid request. Default: status 200, no body. */
  readonly respond?: CaseResponse;
  readonly expect: Expectation;
  /** Default: all. */
  readonly runners?: readonly RunnerName[];
  /** Set when we differ from EOV on purpose. The EOV runners check `eov` instead of `expect`. */
  readonly differs?: { readonly reason: string; readonly eov: Expectation };
  /** Where the validator and handler sit in an Express app. Needs `runners` set to Express only. */
  readonly express?: ExpressSetup;
}

/** Without it, the validator is on the app and one handler answers every request. */
export interface ExpressSetup {
  readonly operationHandlers?: 'default' | 'module';
  readonly fileUploader?: boolean;
  /** Send a second request through the same middleware after a failed spec load. */
  readonly loadFailure?: boolean;
  readonly fallThrough?: boolean;
  readonly objectSpec?: boolean;
  readonly uploadedFile?: { fieldname: string; originalname: string };
  readonly callbackIssue?: ExpectedIssue;
  readonly noParsers?: boolean;
  readonly onResponseError?: 'unexpected' | 'continue' | 'throw';
  /** Puts the validator and the handler in a `Router` mounted at this path. */
  readonly mount?: string;
  /** Nests the handler in `Router`s: mount paths, outermost first, then its route path. */
  readonly handlerAt?: readonly string[];
  /**
   * Runs a validator for another spec first, then prefixes `req.url` with
   * `urlPrefix`, as a gateway in front of an internal service would.
   */
  readonly gateway?: {
    readonly spec: string;
    readonly options?: ValidatorOptions;
    readonly urlPrefix: string;
  };
  /** EOV's option to match on `req.url` instead of `req.originalUrl`. */
  readonly useRequestUrl?: boolean;
}

export interface CaseRequest {
  readonly fields?: readonly (readonly [string, string])[];
  readonly files?: readonly (readonly [string, string])[];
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
  readonly jsonEmpty?: boolean;
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  /** Text strings with a text media type use `res.send()`. Other bodies use `res.json()`. */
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
  /** The base path and path template the handler's request matched, e.g. `/v1/pets/{id}`. */
  readonly route?: string;
  /** Response headers that must be present, with lower-case names, e.g. `allow`. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Checked only when given. */
  readonly body?: unknown;
}
