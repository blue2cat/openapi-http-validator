# Introduction

openapi-http-validator checks HTTP requests and responses against an OpenAPI
3.0 or 3.1 document. A framework-independent core does the validation, and
adapters connect it to Express and to Fetch-based servers such as Hono, Bun,
Deno and Cloudflare Workers.

It's meant to replace
[express-openapi-validator](https://github.com/cdimascio/express-openapi-validator)
and to accept its main options.

::: warning Status
The core and adapters validate JSON, text and URL-encoded requests and JSON responses.
Read the [current limits](#current-limits) before using it.
:::

## Entry points

| Import                           | Contents                                                  |
| -------------------------------- | --------------------------------------------------------- |
| `openapi-http-validator`         | `createValidator`, `ValidationError` and the public types |
| `openapi-http-validator/express` | Express adapter                                           |
| `openapi-http-validator/fetch`   | Fetch adapter                                             |
| `openapi-http-validator/hono`    | Hono adapter                                              |

## Compatibility

- Node.js 22.12 and later, plus Bun, Deno and Cloudflare Workers
- ESM and CommonJS
- TypeScript 5.0 and later, including `moduleResolution: "node"`
- Express 4 and 5

## Validate a request

Call `createValidator` once at startup. It checks the document, resolves
references and compiles the routes and request schemas. Pass a document
object. For external references, supply a `baseUrl` and a `readDocument`
function that restricts which locations the document can access. A
relative `$ref` also needs `baseUrl`, and so does any `$ref` inside a schema
whose `$id` is relative.

```ts
import { createValidator } from 'openapi-http-validator';

const validator = await createValidator({
  openapi: '3.1.0',
  info: { title: 'Pets', version: '1' },
  paths: {
    '/pets/{id}': {
      post: {
        parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: { name: { type: 'string' } },
              },
            },
          },
        },
        responses: { 201: { description: 'Created' } },
      },
    },
  },
});

const result = await validator.validateRequest({
  method: 'POST',
  path: '/pets/42',
  headers: { 'Content-Type': 'application/json' },
  body: { name: 'Pip' },
});

if (result.kind === 'valid') {
  console.log(result.operation.path); // /pets/{id}
  console.log(result.values.path.id); // 42 (number)
} else if (result.kind === 'invalid') {
  console.log(result.error.status, result.error.issues[0]?.code);
}
```

Pass the percent-encoded path separately from the query string. By default the body
must already be parsed. Omission or `undefined` means absent, while `null`
is a JSON value. A present body needs a matching media type in
`Content-Type`. Validated values are a fresh copy with lower-case header
names. Path, query and header parameters are converted to their declared
types. Body coercion is off unless you enable `requests.coerceBody`.

Set `requests.allErrors` to `true` to collect issues across path, query and
header parameters and the request body. Routing and unsupported media type
errors still stop validation immediately.

Use `validator.match(method, path)` for routing alone. A match includes the
operation, server base path and decoded path parameters as strings.
Other results distinguish malformed paths, missing paths, undocumented
methods and skipped requests. Both methods report `skipped` for paths
outside the server bases, ignored paths and undocumented routes when
`ignoreUndocumented` is enabled.

Match paths the way your router does. Pass the path it routes on, still
percent-encoded, and set `caseSensitivePaths` to its case rule. Otherwise a
request the validator skips can reach a documented handler unchecked.

The base path is the path part of each server URL, with its variables
expanded. Variables in the scheme or host don't affect it. A URL can also
start with a variable whose values are origins, as in `{server}/v1` with
`https://api.example.com` as the value.

## Current limits

The factory checks option names and values before reading the document.
Unknown options, including EOV's `serDes`, and invalid values reject with
a `TypeError`. For example, `requests.coerceBody` accepts only `true`,
`false` or `'array'`.

- Request validation supports simple, label and matrix path parameters,
  simple headers, form cookies and query parameters with `form`, `deepObject`,
  `spaceDelimited` or `pipeDelimited`. Every declared path parameter must
  appear in the path, or the factory rejects with `invalid_document`.

  In any parameter location, use `content` with one media type instead of
  `schema`, `style` and `explode`. The validator parses `application/json` and
  concrete `+json` values before checking the media type schema, without
  coercing JSON types. For example, `?filter=%7B%22id%22%3A2%7D` supplies
  `{"id":2}`. Invalid JSON produces `malformed_json`. Use `text/plain` for a
  single text value with ordinary parameter coercion. Other parameter media
  types reject at startup. These declarations allow one optional `charset`
  parameter. Malformed or repeated parameters reject at startup.

  Simple arrays use commas (`red,blue`). Simple objects use alternating keys
  and values (`size,2,color,red`) or, with `explode: true`, pairs
  (`size=2,color=red`). Path separators are split before percent decoding,
  so `a%2Cb,c` gives the array `['a,b', 'c']`. A scalar keeps its commas.

  For a path parameter named `id`, label and matrix styles use these forms.

  | Value                       | Label               | Matrix                 |
  | --------------------------- | ------------------- | ---------------------- |
  | Scalar                      | `.red`              | `;id=red`              |
  | Array                       | `.red,blue`         | `;id=red,blue`         |
  | Array with `explode: true`  | `.red.blue`         | `;id=red;id=blue`      |
  | Object                      | `.size,2,color,red` | `;id=size,2,color,red` |
  | Object with `explode: true` | `.size=2.color=red` | `;size=2;color=red`    |

  Both styles default to `explode: false`. Encode literal separators in
  values, for example `%2E` for a dot in an exploded label array.

  Header names are case-insensitive. For declared parameters, repeated
  lines are joined in input order with a comma and space, even across
  different capitalizations. An empty array supplies no lines, while
  `['']` supplies one empty value. Array and object fields are trimmed. Header values
  are never percent decoded. Parameter declarations for `Accept`,
  `Content-Type` and `Authorization` are ignored. Media type and security
  checks still apply.

  Cookie names are case-sensitive. Form cookies use the same collection
  shapes as form query parameters, with semicolons between cookie pairs.
  For example, `tags=red; tags=blue` supplies an exploded array. For
  `explode: false`, use `tags=red,blue`. A plus sign stays a plus.
  Unclaimed cookies pass through unless their name matches an exploded
  object parameter. For that object, supply separate property cookies.
  For direct core calls, supply parsed
  `cookies` and include the matching `Cookie` header to preserve repetitions
  and encoded commas. Parsed values take precedence if they differ.

  Form query parameters use the following serialization rules.

  | Schema                | Default (`explode: true`) | `explode: false`                 |
  | --------------------- | ------------------------- | -------------------------------- |
  | Scalar                | `?limit=2`                | `?limit=2`                       |
  | Array                 | `?ids=2&ids=3`            | `?ids=2,3`                       |
  | Object named `filter` | `?role=admin&active=true` | `?filter=role,admin,active,true` |

  Referenced array and object schemas use the same serialization as inline
  schemas. For example, in OpenAPI 3.1, if `$ref: '#tags'` points to an
  integer array with `$anchor: tags`, `?tag=1&tag=2` yields `[1, 2]` for
  the `tag` parameter. This also works with embedded `$id` resources.

  A single array item still produces an array. Encode commas inside an item
  as `%2C`. For example, `?tags=a%2Cb,c` with `explode: false` yields
  `['a,b', 'c']`. A plus sign means a space. Use `%2B` for a literal plus.
  Encode reserved characters unless the parameter sets `allowReserved: true`.
  Bare names and empty values require `allowEmptyValue: true`. Only exploded
  arrays accept repeated names. Brackets in declared names are literal.

  Exploded form objects collect their declared properties under the parameter
  name. Explicit `additionalProperties: true` or an additional property schema
  also collects unclaimed names except query API keys. Overlapping field
  names or multiple objects claiming additional fields reject at startup.

  For arrays and objects, `spaceDelimited` and `pipeDelimited` default to
  `explode: false`. Use a space, `%20` or `+` between items for
  `?ids=1%202`, or a raw pipe for `?ids=1|2`. Encode a literal pipe as
  `%7C` and a literal plus as `%2B`. Objects alternate keys and values,
  as in `?filter=role|admin|active|true`. With `explode: true`, use
  repeated array names or separate object fields as for form parameters.

  For a `deepObject` query parameter named `filter`, use
  `?filter[role]=admin&filter[active]=true`. Percent-encoded brackets work too.
  The parameter needs an object schema. Set `explode: true` or omit it.
  Each property takes one value. The object schema controls extra properties.
  Literal field names take precedence over bracket parsing. Nested objects
  and indexed arrays such as `filter[ids][0]` are unsupported.

  Even when unknown fields are allowed, an unclaimed field matching an
  exploded object's name fails with `type`.

  Undeclared query parameters fail unless allowed with
  `requests.allowUnknownQueryParameters` or the operation extension
  `x-eov-allow-unknown-query-parameters`.

- With `requests: false`, a matched request returns `unchecked` with its
  operation and base path. Routing still runs.
- Dynamic references in validation are unsupported.
- Use the adapters for buffered JSON responses. Express also checks buffered text. Streaming and compressed bodies are unsupported.

## Schema validation and transformations

Validation returns a copy. Request validation fills missing object properties
with their declared defaults. A root default doesn't supply a missing body.
Response validation leaves missing properties unset. Set `requests.coerceBody`
or `responses.coerceBody` to `true` to convert values such as `"2"` to `2`,
including at the root. The `'array'` setting also wraps single values and
unwraps single-element arrays.

A `readOnly` property is required only on responses when listed in `required`.
A `writeOnly` property is required only on requests. Supplying one in the
wrong direction produces a `readOnly` or `writeOnly` issue, including when
the annotation comes from a referenced schema.

Set `removeAdditional` separately under `requests` and `responses`.
Every enabled mode removes fields forbidden in that direction.

- `false` (default) leaves the body intact for validation.
- `true` removes extra properties where `additionalProperties: false`.
- `'failing'` also removes extras that fail an `additionalProperties` schema.
- `'all'` removes undeclared properties even when the schema allows extras.

Each `oneOf` or `anyOf` alternative starts with the same input. Only the
first successful alternative contributes transformations. A `oneOf` still
requires exactly one match. A `discriminator` never changes which schemas
match. Use `enum` or OpenAPI 3.1 `const` to make alternatives exclusive.
For `allOf`, transformations apply in declaration order and every schema
must pass.

### Formats

`validateFormats` defaults to `'fast'`. Use `true` for the same checks,
`'full'` for stricter checks such as calendar dates, or `false` to skip
built-in and custom checks. This option also controls the mode selected
by EOV's `ajvFormats.mode`. Unknown format names are ignored.

Use `formats` to add or replace checks. A regular expression or synchronous
function checks strings. The object form can also check numbers.
Callbacks must return the boolean `true` to accept a value. Async functions
are rejected at startup.

```ts
const validator = await createValidator(spec, {
  validateFormats: 'full',
  formats: {
    'product-code': /^[A-Z]{3}-[0-9]{4}$/,
    even: { type: 'number', validate: (value) => value % 2 === 0 },
  },
});
```

A failed check has code `format`. Issue paths use JSON Pointer escaping.
For example, the body property `a/b~` has path `/a~1b~0`.

## Security and body reading

The `security` option replaces EOV's `validateSecurity`. **The default checks
credential presence only.** It does not verify passwords, API keys, token
signatures, expiry or scopes. Supply `security.handlers` for authentication
and authorization. With handlers enabled, every scheme in an effective
operation requirement needs a handler at startup, including alternatives.

| Scheme                                 | Default presence check                                             |
| -------------------------------------- | ------------------------------------------------------------------ |
| API key                                | One nonblank string in the named header, query parameter or cookie |
| HTTP Basic                             | `Authorization` with a Basic prefix and a non-whitespace token     |
| HTTP bearer, OAuth 2 or OpenID Connect | `Authorization` with a Bearer prefix and a non-whitespace token    |

Header names and HTTP authentication prefixes are case-insensitive. Query
and cookie names are case-sensitive. Query API keys declared for the operation
pass the unknown-query check. A repeated query key fails its presence check.
Pass parsed cookies in `HttpRequest.cookies` when using the core directly.
The adapters parse the `Cookie` header.

An operation inherits the document's security requirements unless it specifies
its own. An empty list disables security for that operation. Within each list
entry, all schemes must pass. The validator checks the presence of every
credential in that entry before calling any of its handlers. It tries entries
in order until one succeeds. An empty entry (`{}`) permits anonymous access
when none of the declared credentials were supplied.

```ts
const options = {
  security: {
    handlers: {
      token: async ({ request }) => verifyToken(request.headers?.authorization),
    },
  },
  responses: { removeAdditional: true },
};
```

Here `token` is a scheme name and `verifyToken` is your authentication function.
Each handler receives the original core request, scheme name, scheme definition,
required `scopes` and caller's `context`. Return `true` to accept, `false` for
401, or throw an error with an integer `status` from 400 to 599. A 403 result
uses `forbidden`. Other denials use `unauthorized`. Exceptions without a valid
status propagate to the caller. When all alternatives fail, a handler denial
takes precedence over missing credentials.

Setting `security: false` bypasses security checks. Security runs even with
`requests: false`.

## Request bodies

For requests and responses, supply one `Content-Type` line as a string or a
one-element array. Multiple lines count as repeated even across name casing.

A present request body requires a concrete `Content-Type`, even for a single declared
media type. If the operation declares a request body, a supplied header must
match even when the body is empty. An absent body without a header is fine
unless the body is required, in which case validation returns 400 with
`required`. A missing or unmatched type for a present body returns 415 with
`unsupported_media_type`.

The core tries exact types first, then ranges such as `application/*`, then
`*/*`. For example, `application/hal+json` matches `application/*` but needs
its own declaration to take precedence over the range. `application/json`
alone won't match it. Partial wildcards such as `application/*+json` reject
at startup.

Declared parameters must match, except for `charset`, which affects decoding.
Extra parameters are allowed. Within each level, more matching parameters
win, then document order. For example, `application/json; version=2` takes
priority over `application/json` for version 2. Type and parameter names ignore
case. Values are case-sensitive after removing quotes. Duplicate declarations
reject at startup, including variants differing only in charset or parameter order.

To defer parsing, omit `body` and pass an async `readBody(type, charset)` in
the second argument to `validateRequest`. The core calls it once after routing,
security and media checks, with the concrete lower-case type and optional
charset. Return the parsed value or `undefined` for an empty stream. Throw a
`ValidationError` for unavailable input. A JSON syntax error produces
`malformed_json`. Omit the reader for absent or already parsed bodies.

## Response validation

Enable `responses: true` or pass an object with `coerceBody`, `removeAdditional`
and/or `allErrors`. All three default to false. Pass the operation from
`match` or `validateRequest` and the response before serialization.

```ts
const checked = validator.validateResponse(operation, {
  status: 200,
  headers: { 'Content-Type': 'text/plain', 'X-Count': '3' },
  body: 'Three results',
});
if (checked.kind === 'invalid') {
  throw checked.error;
}
```

Send the returned `headers` and `body` so the client receives any transformations.
The core checks parsed values such as JSON objects and text strings. It does
not decode bytes or serialize dates. See [Express](#express-4-and-5) for how the adapter checks headers and buffered bodies.

The status must be an integer from 100 through 599. The core selects the
exact status, then its range (such as `5XX`), then
`default`. It checks application errors too. An invalid or undeclared status fails with
`no_response_schema`, even for an empty response.

- Declared response headers use case-insensitive names and the same simple
  style and content parsing as header parameters. Required headers must be
  present. The result keeps serialized values under lower-case names.
  `allErrors` collects header and body issues together.
- HEAD, 1xx, 204, 205, 304 and declarations without content forbid a body
  (`unexpected_body`). Otherwise a missing or undefined body fails with
  `required`. JSON null, false and the empty string are present values.
- For a present body, the actual `Content-Type` selects the schema. Concrete
  types take precedence over `type/*` and then `*/*`. More matching parameters
  win within a level, with document order breaking ties. Charset does not
  affect selection.
- With no `Content-Type`, the core supplies the single declared concrete type.
  Multiple declarations or a lone wildcard need an explicit type. Ambiguous,
  malformed, repeated or unmatched types fail with
  `no_response_schema`. The core never guesses from `Accept`.

Invalid responses produce a 500 error.
Calling the method when disabled or with a foreign operation throws.

## Adapters

Adapters accept core options and `maxBodyBytes` (default 1 MiB). This limits
request bytes read by the adapter. Configure limits separately on any upstream
parser. Install validation first to reject credentials before reading the body.

The adapters buffer an unread stream once and decode UTF-8. They parse
`application/json` and concrete `+json` types as JSON and other `text/*` types
as strings. For `application/x-www-form-urlencoded`, fields are strings and
repeated names produce arrays. For example, `tag=a&tag=b&name=A+B` gives
`{ tag: ['a', 'b'], name: 'A B' }`. Brackets are literal. Custom field
encodings and multipart parsing are unsupported.

Unsupported raw types (including binary uploads), other charsets and compressed
streams return 415 before reading. A limit violation returns 413 before parsing.
Malformed UTF-8 or JSON returns 400 before parameter validation. Zero bytes
mean absent. For other representations, supply parsed input to the core or
install an Express parser that handles decoding, decompression and size limits.
The core checks parsed input against the selected schema even when it specifies
`format: binary`. A string schema still requires a string.

### Express 4 and 5

```ts
import { middleware } from 'openapi-http-validator/express';

const validate = middleware({ apiSpec: spec, ...options });
app.use(validate);
await validate.ready;
```

`apiSpec` accepts a document or a local JSON or YAML file path. Compilation
starts immediately. Requests wait for readiness and failures go to
`next(error)`. Routes use the original URL including any mount prefix.
Paths match case-insensitively by default, as Express routes them. If you
enable Express's `case sensitive routing`, also set `caseSensitivePaths: true`,
or every request fails with a `TypeError` passed to `next`. Routers from
`express.Router()` don't inherit that setting, so create them with
`caseSensitive: true` as well.
Read validated values from `res.locals.openapi`. The adapter reuses parsed
input after the stream ends. If no parser ran or a parser skipped the type,
the adapter reads the stream itself. A drained stream without a parsed value
returns 400 with `body_consumed`.
Set `writeBack: true` to replace `req.body`, `req.query` and current path
parameters. Express can replace `req.params` again when entering another router.

Express uses `req.cookies` when available and merges in `req.signedCookies`,
giving signed values precedence. For compatibility with EOV, a bearer scheme
with a nonstandard `name` field can use that cookie when `Authorization` is
absent. The handler can read it from `request.cookies`. This fallback is
exclusive to Express. Prefer a standard cookie API key scheme for new specs.

#### EOV reference compatibility

Express accepts two EOV extensions when loading a file or document object.

- A `$ref` directly inside a component map such as `components.parameters`
  or `components.schemas` imports entries from another map. Local entries
  take precedence. Relative references inside imported entries resolve
  against the document that defines them.
- OpenAPI references such as `#components/parameters/Limit` can omit the
  first slash. Schema references keep their usual anchor semantics.

For example, this imports parameters from a sibling file and defines
`Limit` locally, overriding any imported parameter with that name.

```yaml
components:
  parameters:
    $ref: './shared.yaml#/components/parameters'
    Limit:
      name: limit
      in: query
      schema: { type: integer }
```

For document objects, supply `baseUrl` and `readDocument` for relative
external references. To share a spec with the core, Fetch or Hono, put
`$ref` on each component separately and use pointers starting with `#/`.

#### Express responses

Set `responses: true` to check buffered replies, including application 5xx
responses. Set declared headers before sending. The adapter checks the status
and headers available at the first call to `res.json()`, `res.send()` or
`res.end()`. Headers added later by Express, such as an automatic ETag,
are unavailable during validation.

- Use `res.json(value)` or `res.send(object)` for JSON. The adapter sends the
  checked value, including any coercion or property removal.
- For serialized JSON, set a JSON `Content-Type` before calling `send` or
  `end`. The adapter parses the input, reports `malformed_json` on a syntax
  error and serializes the checked value again.
- For text, set the media type explicitly, e.g. `res.type('text').send('OK')`.
  A string without a type defaults to `text/html` for `send` and `text/plain`
  for `end`. For `res.end(string, encoding)`, the adapter checks the resulting
  bytes as UTF-8 for text and JSON. Use `res.end()` for an absent body,
  including HEAD and 204.
- Express 4's legacy two-argument `send` and `json` calls let Express resolve
  the status before validation. Prefer `res.status(code).json(value)` for
  compatibility with Express 5.
- Streams pass through unchecked once a write or header flush commits the
  response. Use buffered replies when validation is required.

Each matching middleware checks the reply once in registration order.
On failure, the adapter clears pending cookies and representation headers
and calls `next(error)`. Error handlers can send a replacement response
without triggering the checks again.

For reporting only, use the Express option `responses.onError` (EOV's
`validateResponses.onError`). Returning from this synchronous callback allows
the original reply through, including fields that failed validation. Throw
to forward the error to Express instead.

```ts
const validate = middleware({
  apiSpec,
  responses: {
    onError(error, _body, request) {
      console.warn(
        request.method,
        error.issues.map((issue) => issue.code),
      );
    },
  },
});
```

### Fetch

```ts
import { createMiddleware } from 'openapi-http-validator/fetch';

const validate = await createMiddleware(spec, options);
const handle = (request: Request) =>
  validate(request, (values) => Response.json(values?.body, { status: 201 }));
```

The handler receives validated values or `undefined` for skipped or unchecked
requests. Use `values.body` because the request stream is consumed once.
Paths match `new URL(request.url).pathname` without decoding, so route on that
same path. A router that decodes `/%761/admin` to `/v1/admin` would run that
handler unchecked. Use the Hono adapter for Hono apps.
An already consumed or locked body yields 400 with `body_consumed`.
Oversized bodies yield 413. Fetch and Hono return JSON validation errors
with an `issues` array containing `in`, `path` and `code`. They preserve
error headers such as `Allow`.

#### Fetch and Hono responses

With `responses` enabled, the adapters check the status and headers before
reading the body. They buffer finite UTF-8 JSON (including `+json`) and
`text/*` responses. Set `maxResponseBytes` to a nonnegative integer to
limit the bytes read from each response (default 1 MiB). This limit is
independent of `maxBodyBytes`. Exceeding it cancels the stream and returns
500 with `body_too_large`, regardless of the declared `Content-Length`.

Use a separate route without response validation for streaming. Event
streams (`text/event-stream`), binary media and non-UTF-8 charsets fail
with `unsupported_media_type`. A supported stream must finish before the
client receives any bytes. The byte limit imposes no timeout. Apply
compression after validation. Encodings other than `identity` fail with
`unsupported_content_encoding`.

The adapters send the headers they checked before reading the stream.
Later changes to the handler's headers have no effect. Header validation
includes all `Set-Cookie` fields in order.

Unchanged bodies keep their original bytes, including JSON whitespace.
An incorrect `Content-Length` is dropped.
When validation changes a value, the adapter sends the checked value and
removes `Content-Length`, `Content-Encoding`, `ETag`, `Content-MD5`, `Digest`,
`Content-Digest` and `Repr-Digest`. The status, status text, separate
`Set-Cookie` fields and other headers survive. Invalid responses become
fresh JSON errors with status 500 and no headers from the rejected response.

### Hono

```ts
import { Hono } from 'hono';
import { createMiddleware, type Variables } from 'openapi-http-validator/hono';

const app = new Hono<{ Variables: Variables }>();
app.use(await createMiddleware(spec, options));
app.post('/pets/:id', (c) => c.json(c.get('openapi')?.body, 201));
```

Hono shares the Fetch behavior and reuses cached request data. Paths match
`c.req.path`, the decoded path Hono routes on, so `/%761/admin` is checked as
`/v1/admin`. Read the validated copy from `c.get('openapi')`. Hono's
`c.req.json()` still reads the original JSON from cache. If response validation
fails, headers from the rejected response, including cookies, are dropped.
