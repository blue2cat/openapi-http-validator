# openapi-http-validator

Validate HTTP requests and responses against an OpenAPI 3.0 or 3.1 document.
Use middleware for Express, Fetch or Hono, or call the validator directly.

## Installation

| Package manager                                                                      | Command                              |
| ------------------------------------------------------------------------------------ | ------------------------------------ |
| <img src="docs/public/package-managers/npm.svg" width="16" height="16" alt=""> npm   | `npm install openapi-http-validator` |
| <img src="docs/public/package-managers/pnpm.svg" width="16" height="16" alt=""> pnpm | `pnpm add openapi-http-validator`    |
| <img src="docs/public/package-managers/bun.svg" width="16" height="16" alt=""> Bun   | `bun add openapi-http-validator`     |
| <img src="docs/public/package-managers/yarn.svg" width="16" height="16" alt=""> Yarn | `yarn add openapi-http-validator`    |

## Quick start

In an Express 4 or 5 app, register the middleware before your routes.
Pass a local YAML or JSON file, or a document object.

```js
import express from 'express';
import { middleware } from 'openapi-http-validator/express';

const app = express();
const validate = middleware({ apiSpec: './openapi.yaml' });
await validate.ready;

app.use(validate);
app.get('/pets/:id', (_req, res) => {
  const { id } = res.locals.openapi.path;
  res.json({ id });
});
```

If your document declares an integer path parameter, `GET /pets/42` gives
the handler the number `42`. For `GET /pets/abc`, the middleware forwards a
400 validation error to your Express error handler.

Request validation is on by default. Set `validateResponses: true` to check replies.
**Security checks only verify that credentials are present by default.**
Supply [authentication handlers](https://openapi-http-validator.github.io/guide/authentication) to verify them.

## Documentation

- [Getting started](https://openapi-http-validator.github.io/guide/) includes a complete, runnable example.
- [Express](https://openapi-http-validator.github.io/guide/express) · [Fetch](https://openapi-http-validator.github.io/guide/fetch) · [Hono](https://openapi-http-validator.github.io/guide/hono)
- [Core API](https://openapi-http-validator.github.io/reference/core) · [Options](https://openapi-http-validator.github.io/reference/options) · [Errors](https://openapi-http-validator.github.io/reference/errors)

The package ships ESM, CommonJS and TypeScript 5.0+ declarations.
Node.js users need version 22.12 or later.

## Contributing

See [Contributing](CONTRIBUTING.md) for development and testing instructions.
Please [report security issues privately](SECURITY.md).

## License

[MIT](LICENSE)
