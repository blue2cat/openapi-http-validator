---
title: Get started with OpenAPI validation
description: Use Node.js and a small OpenAPI document to check two requests and understand a validation error.
---

# Quick start

An OpenAPI document describes the requests your API accepts and the responses
it can send. `openapi-http-validator` checks whether a request follows those rules.

In this example, you'll check two requests for a pet by ID. The API expects
a whole number, so `/pets/42` should pass and `/pets/abc` should fail.
You'll run both checks locally without starting a server.

## Install

You'll need Node.js 22.12 or later. Open a terminal in your project folder.
If you're starting in an empty folder, run `npm init -y` to create a `package.json` file.

Choose your package manager and run the install command.

<!--@include: ../.vitepress/snippets/install.md-->

## Define an endpoint

Create a file named `openapi.json` in your project folder and paste in the JSON below.

The endpoint is `GET /pets/{id}`. The `{id}` part is a **path parameter**.
It's the part of the URL that changes depending on which pet you want.
In `/pets/42`, the value of `id` is `42`.

Look for `"type": "integer"` under `parameters`. That's the rule you'll test.

```json
{
  "openapi": "3.1.0",
  "info": { "title": "Pets", "version": "1.0.0" },
  "paths": {
    "/pets/{id}": {
      "get": {
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": { "type": "integer" }
          }
        ],
        "responses": {
          "200": {
            "description": "Pet details",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "required": ["id"],
                  "properties": { "id": { "type": "integer" } }
                }
              }
            }
          }
        }
      }
    }
  }
}
```

## Validate a request

Create a second file named `check.mjs` in the same folder as `openapi.json`.

The script loads the OpenAPI document and creates a validator once. It then
calls `validateRequest` for each path. A valid request gives you the pet ID.
For an invalid request, the script prints the first problem it finds.

```js
import { createValidator } from 'openapi-http-validator';

import spec from './openapi.json' with { type: 'json' };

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

## Run the example

In the same terminal, run this command.

```sh
node check.mjs
```

You should see two lines of output.

```text
42
400 path /id type
```

For `/pets/42`, the validator converts the text `"42"` from the URL into
the number `42`. The script reads it from `result.values.path.id`.

For `/pets/abc`, the validator can't convert `abc` to an integer.
Here's how to read the second line.

| Output | Meaning                                                   |
| ------ | --------------------------------------------------------- |
| `400`  | The HTTP status your app can return for a bad request.    |
| `path` | The problem is in the URL path.                           |
| `/id`  | The parameter named `id` failed validation.               |
| `type` | The value has the wrong type. The API expects an integer. |

Try changing `/pets/abc` to `/pets/7` in `check.mjs`. Save the file and run
`node check.mjs` again. You should now see `42` and `7`.

## Choose an integration

You can use the same `openapi.json` file in your app. Choose the guide that
matches how your app handles requests.

- [Express](./express.md) for Express 4 or 5 apps
- [Fetch](./fetch.md) for handlers that use `Request` and `Response`
- [Hono](./hono.md) for Hono apps
- [Core API](../reference/core.md) to call the validator directly, as in this example

If you're switching from `express-openapi-validator`, follow the
[migration guide](./migrate-from-eov.md).

The example checks only requests. To check what your app sends back against
the `responses` section of the document, set [`validateResponses: true`](../reference/options.md).

::: important Authentication
By default, the validator checks only that required credentials are present.
Use [security handlers](./authentication.md) to verify credentials and enforce scopes.
:::

## Compatibility

The package supports OpenAPI 3.0 and 3.1. It works with Node.js 22.12 or later
and includes both ES modules and CommonJS, with types for TypeScript 5.0 or later.
The Fetch adapter also works in Bun, Deno and Cloudflare Workers.
