---
title: Migrate from express-openapi-validator
description: Move an Express 4 or 5 app from express-openapi-validator to openapi-http-validator. Map EOV options, update handlers and test the changes.
---

# Migrate from express-openapi-validator

You can keep Express 4 or 5 and your OpenAPI 3.0 or 3.1 document. This guide
uses `express-openapi-validator` (EOV) 5.7.1 as the starting point. You'll
need Node.js 22.12 or later.

If you use EOV to register routes, handle uploads or convert dates, review
[what moves into your app](#what-moves-into-your-app) first.

## Replace the middleware

```sh
npm install openapi-http-validator
```

For example, an app that accepts extra query parameters and checks responses
might use EOV like this.

```js
import * as OpenApiValidator from 'express-openapi-validator';

app.use(express.json());
app.use(
  OpenApiValidator.middleware({
    apiSpec: './openapi.yaml',
    validateRequests: { allowUnknownQueryParameters: true },
    validateResponses: true,
  }),
);
```

Replace that setup with the following code. The validator can read JSON
itself, so you can remove `express.json()` for these routes.

```js
import { middleware } from 'openapi-http-validator/express';

const validate = middleware({
  apiSpec: './openapi.yaml',
  requests: { allowUnknownQueryParameters: true },
  responses: true,
});
await validate.ready;

app.use(validate);
```

`middleware()` returns one Express handler. Await its `ready` promise before
`app.listen()` so a bad document or missing reference stops startup. In
CommonJS, use `require('openapi-http-validator/express')` and await
`validate.ready` inside your async startup function.

Register routes after the validator and the error handler last. See the
[complete Express example](./express.md).

## Map your options

Unknown options fail at startup, even if you set them to `false`. Remove
unused options before passing your configuration to `middleware()`.

| EOV option                                        | Replacement                            | Default or change                                                                              |
| ------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `apiSpec`                                         | `apiSpec`                              | Pass a document object or local YAML or JSON path.                                             |
| `validateApiSpec`                                 | `validateSpec`                         | On                                                                                             |
| `validateRequests`                                | `requests`                             | On. Setting it to `false` leaves routing and security checks enabled.                          |
| `validateResponses`                               | `responses`                            | Off                                                                                            |
| `validateResponses.onError`                       | `responses.onError`                    | A synchronous callback can let an invalid reply through.                                       |
| `validateSecurity`                                | `security`                             | Checks for credentials by default.                                                             |
| `validateSecurity.handlers` or `securityHandlers` | `security.handlers`                    | [Update the arguments](#update-security-handlers).                                             |
| `validateRequests.coerceTypes`                    | `requests.coerceBody`                  | Off. Parameters always convert to their declared types.                                        |
| `validateResponses.coerceTypes`                   | `responses.coerceBody`                 | Off                                                                                            |
| `validateRequests.allowUnknownQueryParameters`    | `requests.allowUnknownQueryParameters` | Off. The operation's `x-eov-allow-unknown-query-parameters` takes precedence.                  |
| `ignorePaths`, `ignoreUndocumented`               | Same names                             | Both skip all checks for matching requests.                                                    |
| `ajvFormats.mode` or `validateFormats`            | `validateFormats`                      | Use `'fast'` (default), `'full'` or `false`.                                                   |
| `formats`                                         | `formats`                              | Use an object keyed by format name with [synchronous checks](../reference/options.md#formats). |
| `unknownFormats`                                  | Remove it                              | Unknown formats are ignored. To disable all format checks, set `validateFormats: false`.       |

Keep `allErrors` and `removeAdditional` under `requests` or `responses`.
Both default to `false`. Replace any top-level `coerceTypes` with
`coerceBody` in each direction that needs it. See the
[request and response options](../reference/options.md#request-and-response-options)
for the supported modes.

## Read validated values

By default, the validator puts converted values and defaults in
`res.locals.openapi`. For example, if the document declares both `id` and
`limit` as integers, `GET /pets/42?limit=2` gives this handler two numbers.

```js
app.get('/pets/:id', (_req, res) => {
  const { path, query } = res.locals.openapi;
  res.json({ id: path.id, limit: query.limit });
});
```

Use `body`, `headers` and `cookies` on the same object. EOV's `req.openapi`
held route metadata. The new object holds validated values and is absent
when validation is skipped or `requests: false`.

To migrate existing routes gradually, add `writeBack: true`. It updates
`req.body`, `req.query` and the current `req.params`. Express can replace
`req.params` when it matches a route, so read path values from
`res.locals.openapi.path` even with write-back enabled.

## Update security handlers

The default check only confirms that the required credentials are present.
Keep your code that verifies credentials and scopes.

EOV calls a handler with `(req, scopes, schema)`. The new handler receives
one object. Use `context` for the Express request and `request` for the
validator's HTTP request. For example, wrap an existing `checkToken`
function like this.

```js
const security = {
  handlers: {
    token({ context, scopes, scheme }) {
      return checkToken(context, scopes, scheme);
    },
  },
};
```

Pass `security` to `middleware({ apiSpec, security })`. Use the scheme names
from your document and provide a handler for every scheme in use. Return
`true` to allow access, return `false` for 401 or throw an error with
`status: 403` to deny access. Handlers can be async.

OAuth 2 and OpenID Connect require a bearer token before the handler runs.
If an operation allows anonymous access, declare it in the
[security requirements](./authentication.md#how-requirements-work).

## What moves into your app

- **Routes.** Remove `operationHandlers` and register each handler with
  Express. If you used `req.openapi` to select a handler by operation ID,
  make that choice when you register the route.
- **Uploads.** Replace `fileUploader` or `multerOpts` with your own multipart
  middleware before validation. The validator checks the parsed `req.body`.
  Check files on `req.file` or `req.files` separately.
- **Conversions.** Remove `serDes`. A `date` or `date-time` string stays a
  string. Convert it after validation if your app needs a `Date`, and
  format dates as strings before sending a response.

For JSON, text and URL-encoded forms, put validation first so security
checks run before the body is read. The default limit is 1 MiB. Set
`maxBodyBytes` to change it. If you keep an upstream parser, set its own
limit because the validator reuses the parsed body. See
[supported request bodies](../reference/validation.md#request-bodies).

## Check routes and references

- Remove `useRequestUrl`. The validator uses `req.originalUrl`. For a router
  mounted at `/api` with a documented path of `/pets`, set
  `servers: [{ url: '/api' }]`. Requests outside all server base paths
  pass through unchecked.
- Match Express's routing settings with `caseSensitivePaths` and
  `strictTrailingSlash`. Both default to `false`. Enable
  [`wildcardPaths`](../reference/options.md#routing) for catch-all templates.
- Remove `$refParser`. Local references resolve relative to the spec file.
  For an object with relative external references, supply
  [`baseUrl` and `readDocument`](../reference/options.md#external-references).
- Express accepts a `$ref` on a whole component map and pointers such as
  `#components/parameters/Limit`. To share the document with other adapters,
  reference each component separately and use `#/components/parameters/Limit`.

## Update error handling

Replace checks for EOV error classes and `error.errors` with
`isValidationError` and `error.issues`. Forward headers such as `Allow`
on a 405. If clients depend on your old error format, translate issues
in this handler.

```js
import { isValidationError } from 'openapi-http-validator';

app.use((error, _req, res, next) => {
  if (!isValidationError(error)) {
    return next(error);
  }

  const issues = error.issues.map(({ in: location, path, code }) => ({ in: location, path, code }));
  res.set(error.headers ?? {});
  res.status(error.status).json({ issues });
});
```

Match [issue codes](../reference/errors.md#issue-codes) and locations in
tests. For example, a non-integer `limit` produces
`{ in: 'query', path: '/limit', code: 'type' }`. The path is a JSON Pointer
within the query. Message wording can change.

## Test before removing EOV

Run your existing integration tests with the new middleware. Include these
cases if your app uses them.

- **Routing and security.** Try the mounted URL with missing and invalid
  credentials. Check that only the routes you intend to skip bypass validation.
- **Query arrays.** For a comma-separated array, `?tags=a%2Cb,c` gives
  `['a,b', 'c']`. EOV splits encoded commas too.
- **Schemas.** Remove `validateRequests.discriminator`. A `oneOf` value
  must match exactly one branch, even with a discriminator. Give each
  branch a distinct required tag using `enum` or OpenAPI 3.1 `const`.
- **Responses.** With `responses: true`, test status codes, required headers,
  text and empty replies. The validator checks `res.send()` and `res.end()`
  as well as `res.json()`. Streaming writes and flushed headers bypass checks.
  An invalid reply produces 500 unless
  [`responses.onError`](./express.md#responses) returns normally, in which
  case the original invalid reply goes to the client.

Once the tests pass and you've removed the last EOV import, run
`npm uninstall express-openapi-validator`.
