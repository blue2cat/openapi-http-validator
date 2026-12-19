# Introduction

openapi-http-validator checks HTTP requests and responses against an OpenAPI
3.0 or 3.1 document. A framework-independent core does the validation, and
adapters connect it to Express and to Fetch-based servers such as Hono, Bun,
Deno and Cloudflare Workers.

It's meant to replace
[express-openapi-validator](https://github.com/cdimascio/express-openapi-validator)
and to accept its main options.

::: warning Status
Nothing validates yet: `createValidator` always rejects, and the adapter entry
points are empty.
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
