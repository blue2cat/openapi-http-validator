---
title: OpenAPI security and authentication
description: Declare OpenAPI security schemes and register handlers that verify bearer tokens, API keys and scopes before a request is accepted.
---

# Authentication

**By default, the validator checks only that required credentials are
present.** Your application must verify API keys, passwords, token signatures,
expiry and scopes.

## Declare a security scheme

For example, add these top-level fields to your OpenAPI document to require
a bearer token.

```yaml
components:
  securitySchemes:
    token:
      type: http
      scheme: bearer
security:
  - token: []
```

## Verify credentials

Register a handler under the same name as the scheme. Here `verifyAuthorization`
is your application's function. It receives the full Authorization header
and returns a boolean or a promise of one.

```js
const options = {
  validateSecurity: {
    handlers: {
      token({ request, scopes }) {
        const header = request.headers?.authorization;
        if (typeof header !== 'string') {
          return false;
        }

        return verifyAuthorization(header, scopes);
      },
    },
  },
};
```

Pass `options` to `createValidator(spec, options)` or
`createMiddleware(spec, options)`. In Express, use
`middleware({ apiSpec: spec, ...options })`. When you supply handlers,
every scheme used by an operation needs one.

- Return `true` to allow access or `false` to reject with 401.
- Throw an error with `status: 403` to deny access with `forbidden`.
  Other integer statuses from 400 to 599 produce `unauthorized` with that
  status. Exceptions without a valid status propagate to your app.

Handlers receive the original request, scheme `name`, `scheme` definition,
required `scopes` and `context`. The adapters provide the Express request,
Fetch request or Hono context.

## How requirements work

Operations inherit the document's `security` unless they declare their own.
Use `security: []` on a public operation.

The validator tries alternatives in order. Within one alternative, every
scheme must pass. An empty alternative (`{}`) allows anonymous access when
no declared credentials were supplied.

API keys can come from a header, query parameter or cookie. HTTP Basic uses
the Basic prefix. HTTP bearer, OAuth 2 and OpenID Connect use the Bearer
prefix. Both prefixes require a token in the Authorization header.

Setting the validator option `validateSecurity: false` disables these checks.
Setting `validateRequests: false` leaves them enabled.
