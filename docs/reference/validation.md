---
title: OpenAPI request and response rules
description: How parameters, request bodies, responses, media types and schemas are checked against your OpenAPI document, including type conversion.
---

# Requests and responses

## Parameters

The validator converts parameters to their declared types. For example,
`?limit=2` gives you the number `2` when `limit` is an integer.
Undeclared query parameters fail with `unknown_parameter` by default.

An omitted query parameter takes its schema's `default`, even when the
parameter is required. The default must pass the schema too. Path, header
and cookie parameters don't take defaults.

| Location | Supported styles                                        | Example                                 |
| -------- | ------------------------------------------------------- | --------------------------------------- |
| Path     | `simple`, `label`, `matrix`                             | `/pets/42`, `/pets/.42`, `/pets/;id=42` |
| Query    | `form`, `deepObject`, `spaceDelimited`, `pipeDelimited` | `?tags=red&tags=blue`                   |
| Header   | `simple`                                                | `X-Tags: red,blue`                      |
| Cookie   | `form`                                                  | `tags=red; tags=blue`                   |

For form query parameters, use repeated names for arrays or
`?tags=red,blue` with `explode: false`. Encode a literal comma as `%2C`
and a literal plus as `%2B`. Empty values need `allowEmptyValue: true`.
Use `deepObject` for fields like `?filter[role]=admin`. Nested objects and
indexed arrays are unsupported.

Header names ignore case. Query and cookie names are case-sensitive.
The validator handles Content-Type and Authorization separately from
ordinary header parameters. Header values arrive as strings. In OpenAPI 3.1,
use `{ type: integer, const: 0 }` to accept a header containing `0`.
A numeric `const` alone does not trigger conversion.

For a parameter using `content`, declare one JSON or plain text media type.
JSON values keep their JSON types. Invalid JSON produces `malformed_json`.

## Request bodies

Send one Content-Type header matching the document whenever a body is
present. Missing or unmatched media types produce 415. A missing required
body produces 400. An empty stream counts as absent and needs no Content-Type. JSON `null` is a value.

If a GET, HEAD or DELETE operation declares no `requestBody`, the validator
ignores any body and leaves the validated `body` undefined. Other methods
reject an undeclared body with 415.

The adapters read uncompressed UTF-8 bodies.

| Content-Type                                  | Validated input                                         |
| --------------------------------------------- | ------------------------------------------------------- |
| `application/json` or a concrete `+json` type | Parsed JSON                                             |
| `text/*`                                      | String                                                  |
| `application/x-www-form-urlencoded`           | Object with string values and arrays for repeated names |

For example, `tag=a&tag=b&name=A+B` becomes
`{ tag: ['a', 'b'], name: 'A B' }`. Brackets in field names are literal.

For multipart, binary or compressed requests, parse the body yourself
and pass the result to the [core](./core.md) or use an upstream Express parser.
Set a size limit wherever you read the body.

## Responses

Enable `validateResponses: true` to check status, headers and body, including
application error responses. A validation failure produces a 500 error.

1. The validator looks for an exact status, then a range such as `2XX`,
   then `default`. An undeclared status fails with `no_response_schema`.
2. Required response headers must be present. Header names ignore case.
3. HEAD, 1xx, 204, 205, 304 and responses without declared content forbid
   a body. Other responses require one.

Use buffered JSON or text with the adapters. See [Express](../guide/express.md#responses)
and [Fetch and Hono](../guide/fetch.md#responses-and-errors) for streaming
behavior and limits.

## Media types

For requests and responses, an exact match takes priority over a range
like `application/*`, then `*/*`. Declare `application/hal+json` separately
from `application/json`. Partial wildcards like `application/*+json` are
unsupported.

Declared parameters must match, except for `charset`. More matching
parameters take priority, then document order. For a response without
Content-Type, the core can infer the type only when the document declares
a single concrete media type.

Empty parameters, such as the trailing `;` in `application/json;`, are ignored.

## Schema rules

- Requests fill missing object properties with declared defaults. A default
  cannot supply a missing body. Responses leave missing properties unset.
- `readOnly` fields belong in responses and `writeOnly` fields in requests.
  Supplying either in the wrong direction fails validation unless you enable
  [property removal](./options.md#request-and-response-options).
- Body values keep their types unless you enable `coerceBody`.
- `oneOf` requires exactly one match. `anyOf` uses the first successful
  alternative's transformations. A discriminator alone cannot make alternatives
  exclusive. Use `enum` or OpenAPI 3.1 `const` for that.
- `allOf` applies transformations in declaration order. Every schema must pass.
