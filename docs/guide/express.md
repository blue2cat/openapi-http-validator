---
title: Express OpenAPI validation middleware
description: Validate Express 4 and 5 requests and responses against an OpenAPI document, and migrate from express-openapi-validator.
---

# Express

Use `middleware` with Express 4 or 5. Pass a local YAML or JSON file path
as `apiSpec`, or import the [example document](./index.md#define-an-endpoint).

```js
import express from 'express';
import { isValidationError } from 'openapi-http-validator';
import { middleware } from 'openapi-http-validator/express';

import spec from './openapi.mjs';

const app = express();
const validate = middleware({ apiSpec: spec, responses: true });
await validate.ready;

app.use(validate);
app.get('/pets/:id', (_req, res) => {
  const { id } = res.locals.openapi.path;
  res.json({ id });
});

app.use((error, _req, res, next) => {
  if (!isValidationError(error)) {
    return next(error);
  }

  const issues = error.issues.map(({ in: location, path, code }) => ({ in: location, path, code }));
  res.set(error.headers ?? {});
  res.status(error.status).json({ issues });
});

export default app;
```

Await `validate.ready` before listening so an invalid document stops startup.
The middleware forwards [validation errors](../reference/errors.md) to
`next(error)`. Register your error handler after the routes.

## Requests

Register validation before body parsers so security checks run before the
body is read. The middleware can also reuse a body parsed upstream. In that
case, set the size limit on the upstream parser.

Read validated values from `res.locals.openapi`. Set `writeBack: true` to
also update `req.body`, `req.query` and the current `req.params`. Express
can replace `req.params` when it enters another router.

The validator uses the original URL, including any mount prefix. Include
that prefix in your OpenAPI server URL. If you enable Express's
`case sensitive routing`, set `caseSensitivePaths: true` and create nested
routers with `caseSensitive: true` too.

## Responses

With `responses: true`, set the status and declared headers before calling
`res.json()`, `res.send()` or `res.end()`. Use `res.json(value)` for JSON,
`res.type('text').send(value)` for plain text and `res.end()` for an empty
response. Streaming writes and flushed headers bypass response validation.

An invalid reply goes to the error handler with status 500. To log failures
while still sending the **original, invalid response**, provide a synchronous
`responses.onError(error, body, request)` callback. Throw the error from the
callback to block the reply.

## Migrating from express-openapi-validator

Keep `middleware({ apiSpec })` and update your options.

| express-openapi-validator   | openapi-http-validator            |
| --------------------------- | --------------------------------- |
| `validateRequests`          | `requests`                        |
| `validateResponses`         | `responses`                       |
| `validateResponses.onError` | `responses.onError`               |
| `validateSecurity`          | [`security`](./authentication.md) |
| `ajvFormats.mode`           | `validateFormats`                 |

Review the [available options](../reference/options.md). Unknown options,
including `serDes`, fail at startup.

Express also accepts a `$ref` on a whole component map and OpenAPI pointers
such as `#components/parameters/Limit`. To share the document across adapters,
reference each component separately and start JSON Pointers with `#/`.
