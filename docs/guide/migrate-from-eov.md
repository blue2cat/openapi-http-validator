---
title: Migrate from Express Openapi Validator
description: Replace express-openapi-validator in Express 4 or 5. Update your options, handlers and tests.
---

# Migrate from Express Openapi Validator

This guide covers `express-openapi-validator` (EOV) 5.7.1 on Express 4 and 5. You need Node.js 22.12 or later and an OpenAPI 3.0 or 3.1 document.

## Replace the middleware

<!--@include: ../.vitepress/snippets/install.md-->

**Before** — EOV accepts extra query parameters and checks responses in this example.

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

**After** — Keep `apiSpec`, `validateRequests` and `validateResponses`. The validator reads JSON itself.

```js
import { middleware } from 'openapi-http-validator/express';

const validate = middleware({
  apiSpec: './openapi.yaml',
  validateRequests: { allowUnknownQueryParameters: true },
  validateResponses: true,
});
await validate.ready;

app.use(validate);
```

Await `validate.ready` before `app.listen()` so an invalid spec stops startup. In CommonJS, use `require('openapi-http-validator/express')` and await `validate.ready` in an async function.

Register the validator first, then your routes, then the error handler. See the [Express example](./express.md).

## Update your options

Remove unknown options. They prevent startup even when set to `false`.

| EOV option                                        | Replacement                                    | Default or change                                                                              |
| ------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `apiSpec`                                         | `apiSpec`                                      | Pass a document object or local YAML or JSON path.                                             |
| `validateApiSpec`                                 | `validateSpec`                                 | On                                                                                             |
| `validateRequests`                                | `validateRequests`                             | On. Setting it to `false` leaves routing and security checks enabled.                          |
| `validateResponses`                               | `validateResponses`                            | Off                                                                                            |
| `validateResponses.onError`                       | `validateResponses.onError`                    | See [response handling](./express.md#responses).                                               |
| `validateSecurity`                                | `validateSecurity`                             | Checks for credentials only.                                                                   |
| `validateSecurity.handlers` or `securityHandlers` | `validateSecurity.handlers`                    | [Change the handler arguments](#update-security-handlers).                                     |
| `validateRequests.coerceTypes`                    | `validateRequests.coerceBody`                  | Off. Parameters always convert to their declared types.                                        |
| `validateResponses.coerceTypes`                   | `validateResponses.coerceBody`                 | Off                                                                                            |
| `validateRequests.allowUnknownQueryParameters`    | `validateRequests.allowUnknownQueryParameters` | Off. `x-eov-allow-unknown-query-parameters` overrides this setting.                            |
| `ignorePaths`, `ignoreUndocumented`               | Same names                                     | Matching requests skip validation.                                                             |
| `ajvFormats.mode` or `validateFormats`            | `validateFormats`                              | Use `'fast'` (default), `'full'` or `false`.                                                   |
| `formats`                                         | `customFormats`                                | Use an object keyed by format name with [synchronous checks](../reference/options.md#formats). |
| `unknownFormats`                                  | Remove it                                      | Unknown formats are ignored. To disable all format checks, set `validateFormats: false`.       |

Rename `allErrors` to `collectAllIssues` and `removeAdditional` to `removeAdditionalProperties` under `validateRequests` or `validateResponses`. Both default to `false`. Replace top-level `coerceTypes` with [`coerceBody`](../reference/options.md#request-and-response-options) under `validateRequests`, `validateResponses` or both.

## Read validated values

Read converted values and defaults from `res.locals.openapi`. If the spec declares `id` and `limit` as integers, this route gets the numbers `42` and `2` for `GET /pets/42?limit=2`.

```js
app.get('/pets/:id', (_req, res) => {
  const { path, query } = res.locals.openapi;
  res.json({ id: path.id, limit: query.limit });
});
```

The same object holds `body`, `headers` and `cookies`. It has no EOV route metadata. Skipped requests and `validateRequests: false` leave it unset.

Set `writeBack: true` to update `req.body`, `req.query` and `req.params` while you migrate. Express can replace `req.params`, so use `res.locals.openapi.path` for path values.

## Update security handlers

By default, the validator only checks that credentials are present. Keep your code that verifies credentials and scopes.

EOV passes `(req, scopes, schema)`. The new handler gets one object. Use `context` to pass the Express request to your existing handler.

```js
const validateSecurity = {
  handlers: {
    token({ context, scopes, scheme }) {
      return checkToken(context, scopes, scheme);
    },
  },
};
```

Use `middleware({ apiSpec, validateSecurity })`. Add one handler for each scheme you use, under its name in the spec. Handlers can be async.

- Return `true` to allow access.
- Return `false` for 401.
- Throw an error with `status: 403` for 403.

OAuth 2 and OpenID Connect require a bearer token before the handler runs. Declare [anonymous access](./authentication.md#how-requirements-work) in the spec.

## Handle routes, uploads and dates

- **Routes.** Replace `operationHandlers` with [`resolveHandler`](./express.md#operation-handlers) to resolve each handler at startup. You can also register routes directly with Express.
- **Uploads.** Replace `fileUploader` or `multerOpts` with multipart middleware before validation. The validator checks `req.body`. Check `req.file` or `req.files` yourself.
- **Dates.** Remove `serDes`. Dates stay strings. Convert them to `Date` objects after validation if needed. Send dates as strings.

For [JSON, text and URL-encoded forms](../reference/validation.md#request-bodies), let the validator read the body after security checks. Set `maxRequestBodyBytes` to change the 1 MiB limit. If another parser reads the body first, set the limit there.

EOV accepts any body on an operation without a `requestBody`. The new validator ignores one on GET, HEAD and DELETE and rejects it with 415 on other methods. EOV also rejects a request with no body and no Content-Type, even when the body is optional. Set `required: true` on a `requestBody` your handler needs.

## Check routes and references

- Keep EOV’s `useRequestUrl: true` if your spec describes paths relative to a [mounted router](./express.md#mounted-routers). The default uses `req.originalUrl` and includes the mount prefix.
- Match Express routing with `caseSensitivePaths` and `strictTrailingSlash`. Both default to `false`. Enable [`wildcardPaths`](../reference/options.md#routing) for catch-all routes.
- Remove `$refParser`. Local references resolve relative to the spec file. For a spec object with relative references to other files, set [`documentUrl` and `readDocument`](../reference/options.md#external-references).
- Express accepts a `$ref` on a whole component map and pointers like `#components/parameters/Limit`. For other adapters, reference each component separately and use `#/components/parameters/Limit`.

## Update error handling

Use `isValidationError` and read `error.issues` instead of `error.errors`. Forward headers such as `Allow` on a 405. If clients expect the old error format, convert the issues here.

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

Test the [issue code and location](../reference/errors.md#issue-codes). For example, `?limit=abc` produces `{ in: 'query', path: '/limit', code: 'type' }` when `limit` must be an integer. Message wording can change.

## Test before removing EOV

Run your integration tests and check these cases.

- **Security.** Try missing and invalid credentials on mounted routes. Check which paths skip validation.
- **Query arrays.** For comma-separated values, `?tags=a%2Cb,c` gives `['a,b', 'c']`. EOV also splits encoded commas.
- **Schemas.** Remove `validateRequests.discriminator`. A value must match exactly one `oneOf` branch. Give each branch a unique required tag with `enum` or OpenAPI 3.1 `const`.
- **Responses.** Enable `validateResponses: true` and test status codes, required headers, JSON, text and empty replies. Streaming writes and flushed headers skip validation.
- **Invalid replies.** Expect 500. If [`validateResponses.onError`](./express.md#responses) returns normally, the client gets the original invalid reply.

Once tests pass and all EOV imports are gone, run `npm uninstall express-openapi-validator`.
