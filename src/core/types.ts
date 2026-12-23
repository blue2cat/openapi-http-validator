import type { ValidationError } from './errors.ts';

/** Top-level fields of an OpenAPI 3.0 or 3.1 document. Their contents are checked at runtime. */
export interface OpenApiDocumentFields {
  readonly openapi: string;
  readonly info?: unknown;
  readonly jsonSchemaDialect?: unknown;
  readonly servers?: unknown;
  readonly paths?: unknown;
  readonly webhooks?: unknown;
  readonly components?: unknown;
  readonly security?: unknown;
  readonly tags?: unknown;
  readonly externalDocs?: unknown;
  readonly [extension: `x-${string}`]: unknown;
}

/**
 * An OpenAPI 3.0 or 3.1 document. A misspelled top-level key in an object
 * literal is a type error; documents typed by other libraries only need an
 * `openapi` string.
 */
export type OpenApiDocument = OpenApiDocumentFields | { readonly openapi: string };

export interface ValidatorOptions {
  /** URL of the document itself. Relative external `$ref`s resolve against it. */
  readonly documentUrl?: string;
  /**
   * Loads and parses a document that an external `$ref` points to. Called at
   * most once per URL. Without it, an external `$ref` is an error.
   * The spec and its dependencies control these URLs. Restrict the locations
   * this reader can access, including redirect targets.
   */
  readonly readDocument?: (url: string) => Promise<unknown>;
  /** Check the document against the official OpenAPI schema. Default `true`. */
  readonly validateSpec?: boolean;

  /** Requests whose path matches are passed through without any checks. */
  readonly ignorePaths?: RegExp | ((path: string) => boolean);
  /**
   * Pass through undocumented paths and methods instead of failing with 404
   * or 405. Default `false`.
   */
  readonly ignoreUndocumented?: boolean;
  /**
   * Match paths case-sensitively. Default `true`, or `false` in the Express
   * adapter to follow Express routing.
   */
  readonly caseSensitivePaths?: boolean;
  /** Treat `/pets/` and `/pets` as different paths. Default `false`. */
  readonly strictTrailingSlash?: boolean;
  /**
   * Allow the non-standard templates `{name}*`, `{name}(*)` and `*name`,
   * which match the rest of the path. Default `false`.
   */
  readonly wildcardPaths?: boolean;

  /** Validate parameters and body. Routing and security remain independent. Default `true`. */
  readonly validateRequests?: boolean | RequestOptions;
  /** Prepare response validation. Default `false`. */
  readonly validateResponses?: boolean | ResponseOptions;
  /** Default `true` checks credential presence only. Supply handlers to authenticate. */
  readonly validateSecurity?: boolean | SecurityOptions;

  /** Custom formats by name. They can replace built-in ones. */
  readonly customFormats?: Readonly<Record<string, FormatCheck>>;
  /**
   * Check `format` keywords. `'fast'` (or `true`) uses simpler checks for
   * formats such as `date-time`; `'full'` follows their specs exactly.
   * Default `'fast'`.
   */
  readonly validateFormats?: boolean | 'fast' | 'full';
}

export interface RequestOptions {
  /**
   * Accept query parameters the operation doesn't declare. Default `false`.
   * An operation can override it with `x-eov-allow-unknown-query-parameters`.
   */
  readonly allowUnknownQueryParameters?: boolean;
  /**
   * Convert body values to the declared types, e.g. `"1"` to `1`; `'array'`
   * also wraps a lone value where an array is expected. Default `false`.
   * Parameters are always converted.
   */
  readonly coerceBody?: boolean | 'array';
  /** Remove disallowed properties instead of rejecting the request. See {@link RemoveAdditional}. */
  readonly removeAdditionalProperties?: RemoveAdditional;
  /**
   * Report every issue, not just the first. Default `false`. Costly on large
   * invalid inputs, so avoid it for untrusted traffic.
   */
  readonly collectAllIssues?: boolean;
}

export interface ResponseOptions {
  /** As {@link RequestOptions.coerceBody}, for response bodies. Default `false`. */
  readonly coerceBody?: boolean | 'array';
  /** As {@link RequestOptions.removeAdditionalProperties}, for response bodies. */
  readonly removeAdditionalProperties?: RemoveAdditional;
  /** Collect issues across response headers and body. Default `false`. */
  readonly collectAllIssues?: boolean;
}

/**
 * Every enabled mode removes read-only request fields and write-only response fields.
 * The mode also controls removal of undeclared properties.
 * - `false` (default): none.
 * - `true`: undeclared ones, where the schema sets `additionalProperties: false`.
 * - `'failing'`: also those that fail an `additionalProperties` schema.
 * - `'all'`: every undeclared one, whatever `additionalProperties` says.
 */
export type RemoveAdditional = boolean | 'failing' | 'all';

export interface SecurityOptions {
  /**
   * Authenticators keyed by name in `components.securitySchemes`. Without
   * them, only the presence of credentials is checked. With them, every
   * scheme the document uses needs one.
   */
  readonly handlers?: Readonly<Record<string, SecurityHandler>>;
}

/**
 * Authenticates a request for one security scheme. Return `true` to accept,
 * `false` to fail with 401, or throw an error with a numeric `status`, such
 * as 403, to fail with that status.
 */
export type SecurityHandler = (input: SecurityHandlerInput) => boolean | Promise<boolean>;

export interface SecurityHandlerInput {
  readonly request: HttpRequest;
  /** The scheme's key in `components.securitySchemes`. */
  readonly name: string;
  /** The Security Scheme Object from the document. */
  readonly scheme: Readonly<Record<string, unknown>>;
  /** Scopes the operation requires for this scheme. */
  readonly scopes: readonly string[];
  /** Whatever the caller passed to `validateRequest`. The Express adapter passes `req`. */
  readonly context: unknown;
}

/** A custom format. A function or RegExp checks strings; the object form can check numbers. */
export type FormatCheck =
  | RegExp
  | ((value: string) => boolean)
  | { readonly type: 'string'; readonly validate: (value: string) => boolean }
  | { readonly type: 'number'; readonly validate: (value: number) => boolean };

/** Headers keyed by name in any case, as in Node's `req.headers`. */
export type HeaderValues = Readonly<Record<string, string | readonly string[] | undefined>>;

/** A request in the shape the core needs. Adapters build it from the framework's request. */
export interface HttpRequest {
  /** In any case. */
  readonly method: string;
  /** Without the query string, still percent-encoded, e.g. `/v1/pets/a%20b`. */
  readonly path: string;
  /** Without the leading `?`, still percent-encoded. */
  readonly query?: string;
  readonly headers?: HeaderValues;
  /** Cookies already parsed by the framework. Matching raw header values preserve encoded delimiters and repetitions. */
  readonly cookies?: Readonly<Record<string, string>>;
  /** Parsed input only. Omitted or undefined means absent. JSON null is a present body. */
  readonly body?: unknown;
}

export interface HttpResponse {
  readonly status: number;
  readonly headers?: HeaderValues;
  /** The value before serialization. Only an omitted or undefined body is absent. */
  readonly body?: unknown;
}

export interface Operation {
  /** Upper-case, e.g. `GET`. */
  readonly method: string;
  /** The path template as written under `paths`, e.g. `/pets/{petId}`. */
  readonly path: string;
  readonly operationId: string | undefined;
  /** Request body media types in document order; empty when there's no body. */
  readonly requestMediaTypes: readonly string[];
  /** Deeply frozen snapshot of the Operation Object. */
  readonly definition: Readonly<Record<string, unknown>>;
}

/**
 * Request values that passed validation, converted to the declared types
 * with defaults filled in. A fresh copy per request, so it's safe to change.
 * Header names are lower-case.
 */
export interface RequestValues {
  path: Record<string, unknown>;
  query: Record<string, unknown>;
  headers: Record<string, unknown>;
  cookies: Record<string, unknown>;
  body: unknown;
}

/**
 * Why a request was passed through unchecked:
 * - `'unmanaged'`: its path is outside every base path in `servers`.
 * - `'ignored'`: its path matches `ignorePaths`.
 * - `'undocumented'`: nothing matched, and `ignoreUndocumented` is on.
 */
export type SkipReason = 'unmanaged' | 'ignored' | 'undocumented';

export type RouteMatch =
  | {
      readonly kind: 'matched';
      readonly operation: Operation;
      /** The matched base path from `servers`, e.g. `/v1`, or empty. */
      readonly basePath: string;
      /** Percent-decoded but not converted to their declared types. */
      readonly pathParams: Readonly<Record<string, string>>;
    }
  | { readonly kind: 'malformed_path'; readonly error: ValidationError }
  | { readonly kind: 'not_found' }
  | {
      readonly kind: 'method_not_allowed';
      /** Upper-case methods the path does document. */
      readonly allow: readonly string[];
    }
  | { readonly kind: 'skipped'; readonly reason: SkipReason };

export type RequestResult =
  /** Routing and security succeeded with request validation disabled. */
  | { readonly kind: 'unchecked'; readonly operation: Operation; readonly basePath: string }
  | {
      readonly kind: 'valid';
      readonly operation: Operation;
      /** The matched base path from `servers`, e.g. `/v1`, or empty. */
      readonly basePath: string;
      readonly values: RequestValues;
    }
  | {
      readonly kind: 'invalid';
      /** `undefined` when routing fails. */
      readonly operation: Operation | undefined;
      readonly error: ValidationError;
    }
  | { readonly kind: 'skipped'; readonly reason: SkipReason };

export type ResponseResult =
  | {
      readonly kind: 'valid';
      /** Checked headers with lower-case names. */
      readonly headers: HeaderValues;
      /** The body to send after configured transformations. */
      readonly body: unknown;
    }
  | { readonly kind: 'invalid'; readonly error: ValidationError };

export interface ValidateRequestOptions {
  /** Read a present body after security and media checks. Receives the concrete lower-case media type and optional charset. */
  readonly readBody?: (type: string, charset?: string) => Promise<unknown>;
  /** Passed to security handlers as `context`. */
  readonly context?: unknown;
}

/** Validates requests and responses against one OpenAPI document. */
export interface Validator {
  /**
   * Finds the operation for a method and path. A path that isn't absolute and
   * percent-encoded, or has malformed escapes, produces a 400 error.
   */
  match(method: string, path: string): RouteMatch;
  /** Checks routing, security and media type before reading and validating input. Never modifies `request`. */
  validateRequest(request: HttpRequest, options?: ValidateRequestOptions): Promise<RequestResult>;
  /**
   * Checks a response to an operation from `match` or `validateRequest`.
   * Without `Content-Type`, a present body requires a single concrete declaration.
   * Throws if the validator was created
   * without `validateResponses` or the operation belongs to another validator.
   */
  validateResponse(
    operation: Operation,
    response: HttpResponse,
    request?: Pick<HttpRequest, 'headers'>,
  ): ResponseResult;
}
