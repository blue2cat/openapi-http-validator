// The public types of the core. Adapters build on these; nothing here may
// mention a framework, a Node API or the JSON Schema engine.
import type { ValidationError } from './errors.ts';

// ---------------------------------------------------------------------------
// The OpenAPI document

/**
 * Top-level fields of an OpenAPI 3.0 or 3.1 document. Their contents are
 * checked at runtime when the validator is created, not by the type system.
 */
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
 * An OpenAPI 3.0 or 3.1 document, as a plain object.
 *
 * Object literals are checked against {@link OpenApiDocumentFields}, so a
 * misspelled top-level key is a type error. Documents typed by other
 * libraries, such as `openapi-types`, are accepted as long as they have an
 * `openapi` string.
 */
export type OpenApiDocument = OpenApiDocumentFields | { readonly openapi: string };

// ---------------------------------------------------------------------------
// Options

/** Options for `createValidator`. The validator never modifies them. */
export interface ValidatorOptions {
  /** URL of the document itself. Relative external `$ref`s resolve against it. */
  readonly baseUrl?: string;
  /**
   * Loads a document that the spec references by URL, such as
   * `./schemas/pet.yaml`, and returns it parsed. Called at most once per URL,
   * while the validator is created.
   *
   * Without it, an external `$ref` is an error. The core never reads files or
   * makes network requests itself.
   */
  readonly readDocument?: (url: string) => Promise<unknown>;
  /** Check the document against the official OpenAPI schema. Default `true`. */
  readonly validateSpec?: boolean;

  /** Requests whose path matches are passed through without any checks. */
  readonly ignorePaths?: RegExp | ((path: string) => boolean);
  /**
   * Pass through requests that match no documented path or method, instead
   * of failing them with 404 or 405. Default `false`.
   */
  readonly ignoreUndocumented?: boolean;
  /** Match paths case-sensitively. Default `true`. */
  readonly caseSensitivePaths?: boolean;
  /** Treat `/pets/` and `/pets` as different paths. Default `false`. */
  readonly strictTrailingSlash?: boolean;
  /**
   * Allow the non-standard wildcard templates `{name}*`, `{name}(*)` and
   * `*name`, which match the rest of the path. Default `false`.
   */
  readonly wildcardPaths?: boolean;

  /** Validate requests. Default `true`. */
  readonly requests?: boolean | RequestOptions;
  /** Prepare response validation. Default `false`. */
  readonly responses?: boolean | ResponseOptions;
  /** Check that requests carry the credentials the document requires. Default `true`. */
  readonly security?: boolean | SecurityOptions;

  /** Extra formats, or replacements for built-in ones, keyed by format name. */
  readonly formats?: Readonly<Record<string, FormatCheck>>;
  /**
   * Check `format` keywords. `'fast'` (the same as `true`) uses simpler,
   * quicker checks for formats such as `date-time` and `email`; `'full'`
   * follows their specifications exactly. Default `'fast'`.
   */
  readonly validateFormats?: boolean | 'fast' | 'full';
  /** Conversions between strings and richer values, such as `Date`, by format. */
  readonly serDes?: readonly SerDes[];
}

/** How requests are validated. */
export interface RequestOptions {
  /**
   * Accept query parameters that the operation doesn't declare. Default
   * `false`. An operation can override it with
   * `x-eov-allow-unknown-query-parameters`.
   */
  readonly allowUnknownQueryParameters?: boolean;
  /**
   * Convert body values to the types the schema declares, e.g. `"1"` to `1`.
   * `'array'` also wraps a single value in an array where the schema expects
   * one. Default `false`. Parameters are always converted, since they arrive
   * as strings.
   */
  readonly coerceBody?: boolean | 'array';
  /** Remove disallowed properties instead of rejecting the request. See {@link RemoveAdditional}. */
  readonly removeAdditional?: RemoveAdditional;
  /**
   * Report every issue instead of stopping at the first. Default `false`.
   * Collecting every error costs more on large invalid inputs, so think
   * twice before turning it on for untrusted traffic.
   */
  readonly allErrors?: boolean;
}

/** How responses are validated. */
export interface ResponseOptions {
  /** As {@link RequestOptions.coerceBody}, for response bodies. Default `false`. */
  readonly coerceBody?: boolean | 'array';
  /** As {@link RequestOptions.removeAdditional}, for response bodies. */
  readonly removeAdditional?: RemoveAdditional;
  /** As {@link RequestOptions.allErrors}, for response bodies. Default `false`. */
  readonly allErrors?: boolean;
}

/**
 * Which properties to remove from a body instead of rejecting it:
 * - `false` (default): none.
 * - `true`: properties a schema doesn't declare, where it sets
 *   `additionalProperties: false`.
 * - `'failing'`: also properties that fail an `additionalProperties` schema.
 * - `'all'`: every property a schema doesn't declare, whatever its
 *   `additionalProperties` says.
 *
 * Removal acts on the validated copy, never on the input.
 */
export type RemoveAdditional = boolean | 'failing' | 'all';

/** How security requirements are checked. */
export interface SecurityOptions {
  /**
   * Functions that authenticate a request, keyed by security scheme name as
   * in `components.securitySchemes`.
   *
   * Without handlers, only presence checks run: an API key, or an
   * `Authorization` header with the right scheme, must be there. With
   * handlers, every scheme the document uses needs one.
   */
  readonly handlers?: Readonly<Record<string, SecurityHandler>>;
}

/**
 * Authenticates a request for one security scheme. Return `true` to accept
 * it. Returning `false` fails it with 401; throwing an error that has a
 * numeric `status`, such as 403, fails it with that status.
 */
export type SecurityHandler = (input: SecurityHandlerInput) => boolean | Promise<boolean>;

/** What a {@link SecurityHandler} receives. */
export interface SecurityHandlerInput {
  readonly request: HttpRequest;
  /** The security scheme's name, as in `components.securitySchemes`. */
  readonly name: string;
  /** The Security Scheme Object from the document. */
  readonly scheme: Readonly<Record<string, unknown>>;
  /** Scopes the operation requires for this scheme. */
  readonly scopes: readonly string[];
  /** Whatever the caller passed to `validateRequest`. The Express adapter passes `req`. */
  readonly context: unknown;
}

/**
 * Checks a value against a custom format. A function or RegExp checks
 * strings; the object form also allows numbers.
 */
export type FormatCheck =
  | RegExp
  | ((value: string) => boolean)
  | { readonly type: 'string'; readonly validate: (value: string) => boolean }
  | { readonly type: 'number'; readonly validate: (value: number) => boolean };

/** Converts values of one `format` between strings and richer types. */
export interface SerDes {
  /** The format this applies to, e.g. `date-time`. Only `type: string` schemas are affected. */
  readonly format: string;
  /** Turns a response value into a string, e.g. a `Date` into ISO 8601. Runs before validation. */
  readonly serialize?: (value: unknown) => string;
  /** Turns a request string into a richer value, e.g. a `Date`. Runs after validation. */
  readonly deserialize?: (value: string) => unknown;
}

// ---------------------------------------------------------------------------
// Requests and responses

/** Header values keyed by name, in any case. The shape Node's `req.headers` has. */
export type HeaderValues = Readonly<Record<string, string | readonly string[] | undefined>>;

/** A request, in the shape the core needs. Adapters build it from the framework's request. */
export interface HttpRequest {
  /** The HTTP method, in any case. */
  readonly method: string;
  /** The URL path without the query string, still percent-encoded, e.g. `/v1/pets/a%20b`. */
  readonly path: string;
  /** The query string without the leading `?`, still percent-encoded. */
  readonly query?: string;
  readonly headers?: HeaderValues;
  /** Cookies already parsed by the framework. When absent, they're read from the `Cookie` header. */
  readonly cookies?: Readonly<Record<string, string>>;
  /** The parsed body: a JSON value, a string, or form fields. `undefined` when there isn't one. */
  readonly body?: unknown;
}

/** A response, in the shape the core needs. */
export interface HttpResponse {
  readonly status: number;
  readonly headers?: HeaderValues;
  /** The body before serialization, e.g. the value passed to `res.json()`. `undefined` when there isn't one. */
  readonly body?: unknown;
}

/** An operation in the document. */
export interface Operation {
  /** The upper-case HTTP method, e.g. `GET`. */
  readonly method: string;
  /** The path template as written under `paths`, e.g. `/pets/{petId}`. */
  readonly path: string;
  readonly operationId: string | undefined;
  /**
   * Media types declared for the request body, in document order. Empty when
   * there's no request body. Adapters use them to decide how to read the body.
   */
  readonly requestMediaTypes: readonly string[];
  /** The Operation Object from the document. Don't modify it. */
  readonly definition: Readonly<Record<string, unknown>>;
}

/**
 * Request values that passed validation: converted to the declared types,
 * with defaults filled in. A fresh copy for each request, so it's safe to
 * change. Header names are lower-case.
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
 * - `'undocumented'`: no documented path or method matched, and
 *   `ignoreUndocumented` is on.
 */
export type SkipReason = 'unmanaged' | 'ignored' | 'undocumented';

/** The result of `Validator.match`. */
export type RouteMatch =
  | {
      readonly kind: 'matched';
      readonly operation: Operation;
      /** The base path from `servers` that the request matched, e.g. `/v1`. Empty when there's none. */
      readonly basePath: string;
      /** Path parameters, percent-decoded but not converted to their declared types. */
      readonly pathParams: Readonly<Record<string, string>>;
    }
  | { readonly kind: 'not_found' }
  | {
      readonly kind: 'method_not_allowed';
      /** Upper-case methods the path does document. */
      readonly allow: readonly string[];
    }
  | { readonly kind: 'skipped'; readonly reason: SkipReason };

/** The result of `Validator.validateRequest`. */
export type RequestResult =
  | {
      readonly kind: 'valid';
      readonly operation: Operation;
      /** The base path from `servers` that the request matched. Empty when there's none. */
      readonly basePath: string;
      readonly values: RequestValues;
    }
  | {
      readonly kind: 'invalid';
      /** `undefined` when no operation matched (404 or 405). */
      readonly operation: Operation | undefined;
      readonly error: ValidationError;
    }
  | { readonly kind: 'skipped'; readonly reason: SkipReason };

/** The result of `Validator.validateResponse`. */
export type ResponseResult =
  | {
      readonly kind: 'valid';
      /**
       * The body to send: a copy with any `removeAdditional`, `coerceBody` or
       * `serDes` changes applied, or the original if nothing changed.
       */
      readonly body: unknown;
    }
  | { readonly kind: 'invalid'; readonly error: ValidationError };

/** Options for one `Validator.validateRequest` call. */
export interface ValidateRequestOptions {
  /** Passed to security handlers as `context`. */
  readonly context?: unknown;
}

/** Validates requests and responses against one OpenAPI document. */
export interface Validator {
  /** Finds the operation for a method and path. Validates nothing. */
  match(method: string, path: string): RouteMatch;
  /**
   * Checks a request in the same order as express-openapi-validator: route,
   * then security, then parameters and body. Never modifies `request`.
   */
  validateRequest(request: HttpRequest, options?: ValidateRequestOptions): Promise<RequestResult>;
  /**
   * Checks a response to an operation that `match` or `validateRequest`
   * returned. `request` supplies the `Accept` header, used to pick a media
   * type when the response has no `Content-Type`.
   *
   * Throws if the validator was created without `responses`.
   */
  validateResponse(
    operation: Operation,
    response: HttpResponse,
    request?: Pick<HttpRequest, 'headers'>,
  ): ResponseResult;
}
