---
title: Hono OpenAPI validation middleware
description: Add OpenAPI request and response validation to a Hono app, and read typed path, query, header and body values from the context.
---

# Hono

Register the middleware before your routes. This example uses the
[Pets document](./index.md#define-an-endpoint) and checks both requests and responses.

```js
import { Hono } from 'hono';
import { createMiddleware } from 'openapi-http-validator/hono';

import spec from './openapi.json' with { type: 'json' };

const app = new Hono();
app.use(await createMiddleware(spec, { validateResponses: true }));

app.get('/pets/:id', (c) => {
  const values = c.get('openapi');
  if (!values) {
    return c.notFound();
  }

  return c.json({ id: values.path.id });
});

export default app;
```

Try `await app.request('/pets/42')`. The response body is `{"id":42}`.
An invalid ID returns a 400 response with an [`issues` array](../reference/errors.md).

## Validated values

Read the validated copy from `c.get('openapi')`. It is `undefined` when
validation is skipped or request checks are disabled. For JSON requests,
`c.req.json()` reads the original data from Hono's cache.

A validator that skips a request leaves `openapi` unchanged, so you can register
one middleware per document when their server base paths differ.

The adapter matches `c.req.path` so validation follows Hono's routing.
It shares the [Fetch response behavior and body limits](./fetch.md#responses-and-errors).

## Response headers

Headers set by middleware registered before the validator, such as CORS headers
or a request ID, stay on validation errors. Headers set by the rejected handler
are dropped.

Hono answers HEAD requests with the GET handler. Declare `head` in your document
to allow them.

## TypeScript

Use the exported `Variables` type to declare the context variable.

```ts
import { Hono } from 'hono';
import type { Variables } from 'openapi-http-validator/hono';

const app = new Hono<{ Variables: Variables }>();
```
