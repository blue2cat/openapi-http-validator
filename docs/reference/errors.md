# Errors

A request or response that doesn't match the document is reported as a
`ValidationError`. The validator returns it in a result with
`kind: 'invalid'`.

When routing fails, the result has no operation. A failure after routing
includes the matched operation. For a 405, `error.headers.Allow` lists the
documented methods.

## `ValidationError`

```ts
import { ValidationError, isValidationError } from 'openapi-http-validator';
```

| Property  | Type                                            | Description                                                        |
| --------- | ----------------------------------------------- | ------------------------------------------------------------------ |
| `status`  | `number`                                        | HTTP status to respond with: 4xx for a request, 500 for a response |
| `issues`  | `readonly ValidationIssue[]`                    | What failed. See [Issues](#issues)                                 |
| `headers` | `Readonly<Record<string, string>> \| undefined` | Headers the response should carry, such as `Allow` on a 405        |
| `message` | `string`                                        | Summary of the first issue. The wording may change in any release  |
| `name`    | `string`                                        | `'ValidationError'`                                                |

### Checking for a `ValidationError`

`isValidationError(value)` is a type guard. It and `instanceof ValidationError`
both accept errors from the ESM and CommonJS builds of the same version, so an
app that loads both copies still recognizes them.

```ts
try {
  // ...
} catch (error) {
  if (isValidationError(error)) {
    console.log(error.status, error.issues);
  }
}
```

## Issues

| Field     | Type            | Description                                                                                  |
| --------- | --------------- | -------------------------------------------------------------------------------------------- |
| `in`      | `IssueLocation` | Where the problem is: `method`, `path`, `query`, `header`, `cookie`, `body` or `response`    |
| `path`    | `string`        | JSON Pointer within that part, such as `/items/0/name` or `/limit`. Empty for the whole part |
| `code`    | `string`        | Stable reason to match on. See [Issue codes](#issue-codes)                                   |
| `message` | `string`        | Human-readable explanation. The wording may change in any release                            |

`in` is `method` for an undocumented method (405) and `response` for a problem
in the response body, status or media type. Response header issues use `header`
and a lower-case header name in the pointer.

::: tip
Match on `code`, `in` and `path`, never on `message`.
:::

## Issue codes

When a value fails its schema, `code` is the JSON Schema keyword that failed,
such as `type` or `required`. Other failures use these codes:

| Code                           | Meaning                                                                                  |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| `malformed_uri`                | The request path is malformed or incorrectly encoded                                     |
| `not_found`                    | No documented path matches the request                                                   |
| `method_not_allowed`           | The path doesn't document the request's method                                           |
| `unsupported_media_type`       | Missing, invalid or unmatched request media type, or unsupported adapter type or charset |
| `unsupported_content_encoding` | The adapter received an unsupported request or response encoding                         |
| `malformed_utf8`               | The request or response stream contains invalid UTF-8                                    |
| `malformed_json`               | A parameter, request body or response body contains invalid JSON                         |
| `body_consumed`                | The body was already consumed or locked without cached input                             |
| `body_too_large`               | The request or response exceeds its adapter byte limit                                   |
| `body_read_failed`             | Response stream failure, non-byte chunk or deeply nested JSON exceeding runtime limits   |
| `unknown_parameter`            | The request has a parameter the operation doesn't declare                                |
| `empty_value`                  | A parameter is empty, and the parameter doesn't allow empty values                       |
| `reserved_character`           | A query parameter contains reserved characters, and it doesn't set `allowReserved`       |
| `unauthorized`                 | Credentials the operation requires are missing or were rejected                          |
| `forbidden`                    | A security handler refused the request with 403                                          |
| `unexpected_body`              | The method, status or response declaration forbids a body                                |
| `no_response_schema`           | No declaration matches the response status or the media type cannot be selected          |

## `DocumentError`

The package exports `DocumentError` and its `DocumentErrorCode` type for
startup diagnostics. A document error identifies the source with `url` and
`pointer`. The combined `location` includes the pointer as a URL fragment.
For conflicts, `previousLocation` can identify a second declaration.
Use `code` to distinguish failures such as `invalid_document` and
`unresolved_reference`.
