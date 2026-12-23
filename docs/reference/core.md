---
title: 'Core API: createValidator'
description: Use createValidator, validateRequest, validateResponse and match to validate HTTP messages against OpenAPI without a framework.
---

# Core API

Use the core directly when you handle routing, body parsing or serialization
yourself. The [getting started example](../guide/index.md) uses the core without a server.

## createValidator(spec, options?)

Pass an OpenAPI document object and optional [settings](./options.md).
Await the result once at startup. The validator resolves references and
compiles the routes and schemas before it accepts requests.

```js
import { createValidator } from 'openapi-http-validator';

import spec from './openapi.json' with { type: 'json' };

const validator = await createValidator(spec, { validateResponses: true });
```

## validateRequest(request, options?)

```js
const result = await validator.validateRequest({
  method: 'GET',
  path: '/pets/42',
});
```

Pass the percent-encoded `path` and `query` separately. Omit the leading
`?` from `query`. Optional `headers` accept strings or arrays of strings.
Pass parsed `cookies` and include the raw Cookie header to preserve repeated
names and encoded separators.

Provide a parsed `body` and its Content-Type. To delay reading until after
routing, security and media checks, omit `body` and supply an async
`readBody(type, charset)` in the second argument. Return the parsed value or
`undefined` for an empty stream. The second argument also accepts `context`
for [security handlers](../guide/authentication.md).

| `result.kind` | What you get                                                               |
| ------------- | -------------------------------------------------------------------------- |
| `valid`       | The matched `operation`, `basePath` and validated `values`                 |
| `invalid`     | A [validation error](./errors.md) and the `operation` if routing succeeded |
| `unchecked`   | The matched `operation` and `basePath` when `validateRequests: false`      |
| `skipped`     | A `reason` of `unmanaged`, `ignored` or `undocumented`                     |

`values` contains `path`, `query`, `headers`, `cookies` and `body`. The
validator returns a fresh copy with lower-case header names. Your input
stays unchanged.

## validateResponse(operation, response)

Enable `validateResponses` at startup. Use an operation returned by the same
validator and pass the response before serialization.

```js
if (result.kind === 'valid') {
  const checked = validator.validateResponse(result.operation, {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    body: { id: result.values.path.id },
  });

  if (checked.kind === 'invalid') {
    throw checked.error;
  }

  console.log(checked.headers, checked.body);
}
```

Send the returned headers and body to preserve [transformations](./validation.md#schema-rules).
Calling this method with response validation disabled or an operation from
another validator throws.

## match(method, path)

Use `validator.match('GET', '/pets/42')` for routing alone. A `matched`
result includes the operation, server base path and decoded `pathParams`
as strings. Other results are `malformed_path`, `not_found`,
`method_not_allowed` (with `allow`) and `skipped`.

Server URLs determine the managed base paths. For example, a server URL
of `https://example.com/v1` matches `/v1/pets/42` and skips `/pets/42`.
Paths outside every base path are `unmanaged`. The [routing options](./options.md#routing)
control which other requests pass through unchecked.
