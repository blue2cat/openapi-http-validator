---
title: Get started with OpenAPI validation
description: Install openapi-http-validator, define an OpenAPI 3.0 or 3.1 endpoint and validate your first HTTP request in Node.js.
---

# Quick start

`openapi-http-validator` checks incoming requests against your OpenAPI 3.0
or 3.1 document. It can also check outgoing responses before they reach
the client.

Already using `express-openapi-validator`? Follow the [migration guide](./migrate-from-eov.md)
to switch an existing Express app.

## Install

```sh
npm install openapi-http-validator
```

## Define an endpoint

If you already have an OpenAPI document, [choose an integration](#choose-an-integration).
To try the validator on its own, save this example as `openapi.mjs`.
It describes an endpoint that accepts an integer ID and returns it as JSON.

```js
export default {
  openapi: '3.1.0',
  info: { title: 'Pets', version: '1.0.0' },
  paths: {
    '/pets/{id}': {
      get: {
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          200: {
            description: 'Pet details',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['id'],
                  properties: { id: { type: 'integer' } },
                },
              },
            },
          },
        },
      },
    },
  },
};
```

## Validate a request

Save this as `check.mjs` beside `openapi.mjs`. Create the validator once at
startup and reuse it for each request.

```js
import { createValidator } from 'openapi-http-validator';

import spec from './openapi.mjs';

const validator = await createValidator(spec);

for (const path of ['/pets/42', '/pets/abc']) {
  const result = await validator.validateRequest({ method: 'GET', path });

  if (result.kind === 'valid') {
    console.log(result.values.path.id);
  }

  if (result.kind === 'invalid') {
    const [issue] = result.error.issues;
    console.log(result.error.status, issue.in, issue.path, issue.code);
  }
}
```

Run `node check.mjs`. The first request gives you a number. The second
identifies the invalid path parameter.

```text
42
400 path /id type
```

## Choose an integration

| Use                              | Where to read validated values     |
| -------------------------------- | ---------------------------------- |
| [Express 4 or 5](./express.md)   | `res.locals.openapi`               |
| [Fetch](./fetch.md)              | The argument to your handler       |
| [Hono](./hono.md)                | `c.get('openapi')`                 |
| [Core API](../reference/core.md) | `result.values` on a valid request |

Each integration checks requests by default. Set [`validateResponses: true`](../reference/options.md)
to validate responses too. The adapters handle JSON, text and URL-encoded
request bodies and buffered JSON and text responses.

::: important Authentication
By default, the validator checks only that required credentials are present.
Use [security handlers](./authentication.md) to verify credentials and enforce scopes.
:::

## Compatibility

The package includes ESM, CommonJS and TypeScript 5.0+ declarations.
Use Node.js 22.12 or later. The Fetch adapter uses the standard `Request`
and `Response` APIs for runtimes such as Bun and Deno.
