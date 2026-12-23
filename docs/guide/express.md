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

import spec from './openapi.json' with { type: 'json' };

const app = express();
const validate = middleware({ apiSpec: spec, validateResponses: true });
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

## Mounted routers

By default, the validator reads `req.originalUrl`, including the mount path.
Set `useRequestUrl: true` when a plugin owns its own spec and the host chooses
where to mount it. The validator reads the path and query from `req.url` as
they reach the middleware, including any earlier rewrites.

```js
const router = express.Router();
router.use(middleware({ apiSpec: spec, useRequestUrl: true }));
app.use('/api/store', router);
```

For `GET /api/store/pets/42`, the spec can declare `/pets/{id}` with a server
URL of `/`. With the default setting, use a server URL of `/api/store` instead.
If you set `ignoreUndocumented: true` to serve extra routes such as
`/openapi.json`, test an invalid request under the mount. A missing path
match would let it reach the handler unchecked.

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

## Operation handlers

Use `resolveHandler` to dispatch directly from the middleware. The resolver
receives an [operation](../reference/core.md) once at startup and returns an
Express handler or a promise for one. If a handler is missing or resolution
fails, `validate.ready` rejects. Your application chooses how to load handlers
and can read extension fields from `operation.definition`.

```js
const handlers = new Map([['GET /pets/{id}', (req, res) => res.json({ id: req.params.id })]]);
const validate = middleware({
  apiSpec: spec,
  writeBack: true,
  ignoreUndocumented: true,
  resolveHandler: (operation) => handlers.get(`${operation.method} ${operation.path}`),
});
await validate.ready;
app.use(validate);
```

Provide a handler for every operation, including any explicit HEAD operations.
The middleware runs enabled security and validation checks before dispatch.
With `writeBack: true`, the handler sees converted path values before Express
can replace `req.params`. Skipped requests continue to `next()`. Handler
exceptions and rejected promises go to `next(error)` on Express 4 and 5.
The middleware wraps falsy rejection reasons and the strings `'route'` and
`'router'` in an Error so Express cannot mistake failures for routing instructions.
Calling `next()` to continue routing keeps response validation active.

## Responses

With `validateResponses: true`, set the status and declared headers before calling
`res.json()`, `res.send()` or `res.end()`. Use `res.json(value)` for JSON,
`res.type('text').send(value)` for plain text and `res.end()` for an empty
response. Streaming writes and flushed headers bypass response validation.

For HEAD requests, the adapter checks the status and headers and lets Express
suppress the body. You can share a handler that calls `res.json(value)` with GET.

An invalid reply goes to the error handler with status 500. To log failures
while still sending the **original, invalid response**, provide a synchronous
`validateResponses.onError(error, body, request)` callback. Throw the error from the
callback to block the reply.

## Migrating from express-openapi-validator

See the [Express Openapi Validator](./migrate-from-eov.md) migration guide for option names, handler examples and changes to test.
