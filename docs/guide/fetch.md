---
title: OpenAPI validation for Fetch handlers
description: Wrap a Fetch Request and Response handler to validate requests and responses against your OpenAPI 3.0 or 3.1 document.
---

# Fetch

Wrap a handler that takes a standard `Request` and returns a `Response`.
This example uses the [Pets document](./index.md#define-an-endpoint).

```js
import { createMiddleware } from 'openapi-http-validator/fetch';

import spec from './openapi.json' with { type: 'json' };

const validate = await createMiddleware(spec, { validateResponses: true });

export function handle(request) {
  return validate(request, (values) => {
    if (!values) {
      return new Response(null, { status: 404 });
    }

    return Response.json({ id: values.path.id });
  });
}
```

Call `handle(request)` from your server. The callback receives the validated
values. It receives `undefined` when validation is skipped or request checks
are disabled. This example returns 404 for those requests.

## Routing and bodies

Route on the same path the validator uses, `new URL(request.url).pathname`.
Decoding it again can send an unchecked request to a documented handler.
For Hono apps, use the [Hono middleware](./hono.md).

Request validation consumes the stream. Read `values.body` in your handler.
An already consumed or locked body produces a 400 `body_consumed` error.

## Responses and errors

Invalid requests return a JSON response with an [`issues` array](../reference/errors.md).
With `validateResponses: true`, invalid replies become 500 responses without the
rejected headers or body.

For HEAD requests, the adapter checks the status and headers. It leaves any
body unchecked for the server to drop.

Response validation buffers JSON and text before sending them. The default
[limit](../reference/options.md#adapter-options) is 1 MiB per request and
1 MiB per checked response. Use a separate handler for streaming and apply
compression after validation.
