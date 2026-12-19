# Introduction

openapi-http-validator checks HTTP requests and responses against an OpenAPI
3.0 or 3.1 document. A framework-independent core does the validation, and
adapters connect it to Express and to Fetch-based servers such as Hono, Bun,
Deno and Cloudflare Workers.

It's meant to replace
[express-openapi-validator](https://github.com/cdimascio/express-openapi-validator)
and to accept its main options.

::: warning Status
The core supports routing, simple path parameters and parsed JSON bodies.
Read the [current limits](#current-limits) before using it.
:::

## Entry points

| Import                           | Contents                                                         |
| -------------------------------- | ---------------------------------------------------------------- |
| `openapi-http-validator`         | `createValidator`, `ValidationError` and the public types        |
| `openapi-http-validator/express` | Express adapter <Badge type="info" text="Not implemented yet" /> |
| `openapi-http-validator/fetch`   | Fetch adapter <Badge type="info" text="Not implemented yet" />   |
| `openapi-http-validator/hono`    | Hono adapter <Badge type="info" text="Not implemented yet" />    |

## Compatibility

- Node.js 22.12 and later, plus Bun, Deno and Cloudflare Workers
- ESM and CommonJS
- TypeScript 5.0 and later, including `moduleResolution: "node"`
- Express 4 and 5

## Validate a request

Call `createValidator` once at startup. It checks the document, resolves
references and compiles the routes and request schemas. Pass a document
object. For external references, supply a `baseUrl` and a `readDocument`
function that restricts which locations the document can access. A
relative `$ref` also needs `baseUrl`, and so does any `$ref` inside a schema
whose `$id` is relative.

```ts
import { createValidator } from 'openapi-http-validator';

const validator = await createValidator({
  openapi: '3.1.0',
  info: { title: 'Pets', version: '1' },
  paths: {
    '/pets/{id}': {
      post: {
        parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: { name: { type: 'string' } },
              },
            },
          },
        },
        responses: { 201: { description: 'Created' } },
      },
    },
  },
});

const result = await validator.validateRequest({
  method: 'POST',
  path: '/pets/42',
  headers: { 'Content-Type': 'application/json' },
  body: { name: 'Pip' },
});

if (result.kind === 'valid') {
  console.log(result.operation.path); // /pets/{id}
  console.log(result.values.path.id); // 42 (number)
} else if (result.kind === 'invalid') {
  console.log(result.error.status, result.error.issues[0]?.code);
}
```

Pass the percent-encoded path separately from the query string. The body
must already be parsed. Omission or `undefined` means absent, while `null`
is a JSON value. A present body needs a declared JSON media type in
`Content-Type`. Validated values are a fresh copy with lower-case header
names. Path parameters are converted to their declared types. Body
coercion is off unless you enable `requests.coerceBody`.

Set `requests.allErrors` to `true` to collect issues across path parameters,
undeclared query names and the JSON body. Routing and unsupported media type
errors still stop validation immediately.

Use `validator.match(method, path)` for routing alone. A match includes the
operation, server base path and decoded path parameters as strings.
Other results distinguish malformed paths, missing paths, undocumented
methods and skipped requests. Both methods report `skipped` for paths
outside the server bases, ignored paths and undocumented routes when
`ignoreUndocumented` is enabled.

The base path is the path part of each server URL, with its variables
expanded. Variables in the scheme or host don't affect it. A URL can also
start with a variable whose values are origins, as in `{server}/v1` with
`https://api.example.com` as the value.

## Current limits

The factory checks option names and values before reading the document.
Unknown options, including EOV's `serDes`, and invalid values reject with
a `TypeError`. For example, `requests.coerceBody` accepts only `true`,
`false` or `'array'`.

- Request validation supports simple scalar path parameters and JSON media
  types including concrete `+json` types. Other parameter locations, parameter
  content, other path styles, array and object path parameters, wildcard media
  types and non-JSON media types reject at startup. Every declared path
  parameter must appear in the path, or the factory rejects with
  `invalid_document`. Undeclared query parameters fail unless allowed with
  `requests.allowUnknownQueryParameters` or the operation extension
  `x-eov-allow-unknown-query-parameters`.
- A declared JSON media type can have a `charset` parameter, which is ignored.
  Other media type parameters reject at startup. Media type names must be
  unique regardless of case and `charset`.
- With `requests: false`, a matched request returns `unchecked` with its
  operation and base path. Routing still runs.
- The factory rejects security requirements unless you explicitly disable
  security with `security: false`. That setting bypasses all credential checks.
- Security handlers, custom formats, dynamic references in request validation
  and response validation are unsupported. Enabling them rejects at startup.
  Calling `validateResponse` throws.
