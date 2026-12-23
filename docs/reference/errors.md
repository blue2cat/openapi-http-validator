---
title: Validation errors and issue codes
description: The ValidationError shape, every issue code and its meaning, and the DocumentError raised when an OpenAPI document is invalid.
---

# Errors

A `ValidationError` includes an HTTP status and an array of issues.
For example, when `id` must be an integer, a request to `/pets/abc`
returns 400 with these issue fields.

```json
{ "issues": [{ "in": "path", "path": "/id", "code": "type" }] }
```

- **Fetch and Hono** return JSON in this shape.
- **Express** forwards the error to [your error handler](../guide/express.md).
- **Core** returns `{ kind: 'invalid', error, ... }`. Request results include
  the operation if routing succeeded.

Use `code`, `in` and `path` in your application. Message wording can change.

## ValidationError

Use `isValidationError(value)` or `value instanceof ValidationError` to
recognize errors from either the ESM or CommonJS build. Both are exported
from `openapi-http-validator`.

| Property  | Type                                            | Description                                                       |
| --------- | ----------------------------------------------- | ----------------------------------------------------------------- |
| `status`  | `number`                                        | HTTP status, typically 4xx for a request and 500 for a response   |
| `issues`  | `readonly ValidationIssue[]`                    | What failed. See [Issues](#issues)                                |
| `headers` | `Readonly<Record<string, string>> \| undefined` | Headers the response should carry, such as `Allow` on a 405       |
| `message` | `string`                                        | Summary of the first issue. The wording may change in any release |
| `name`    | `string`                                        | `'ValidationError'`                                               |

## Issues

| Field     | Type                                | Description                                                                                  |
| --------- | ----------------------------------- | -------------------------------------------------------------------------------------------- |
| `in`      | `IssueLocation`                     | One of `method`, `path`, `query`, `header`, `cookie`, `body` or `response`                   |
| `path`    | `string`                            | JSON Pointer within that part, such as `/items/0/name` or `/limit`. Empty for the whole part |
| `code`    | `string`                            | Stable reason to match on. See [Issue codes](#issue-codes)                                   |
| `params`  | `Readonly<Record<string, unknown>>` | Optional schema constraint details                                                           |
| `message` | `string`                            | Human-readable explanation. The wording may change in any release                            |

`in` is `method` for an undocumented method (405) and `response` for a problem
in the response body, status or media type. Response header issues use `header`
and a lower-case header name in the pointer.

For schema failures, `params` includes keyword-specific details such as
`allowedValues` for `enum`, `limit` for `minimum`, `format` for `format` and
`missingProperty` for `required`. Messages can include those values. Choose
which fields to expose to clients. The default Fetch and Hono error responses
include only `in`, `path` and `code`.

## Issue codes

When a value fails its schema, `code` is the JSON Schema keyword that failed,
such as `type` or `required`. Use the following codes for other failures.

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

## DocumentError

A document error stops startup. Check `code` for the reason, such as
`invalid_document` or `unresolved_reference`. Use `location` to find the
source URL and JSON Pointer. For conflicting declarations, check
`previousLocation` for the other definition.

Use `$ref` for recursive schemas. A circular JavaScript object in a document
fails startup with `invalid_document` at the pointer that closes the cycle.

The package exports `DocumentError` and the `DocumentErrorCode` type.
Invalid validator options raise a `TypeError`.
