# openapi-http-validator

Spec-first OpenAPI request and response validation for Express, Hono, Bun,
Deno, Cloudflare Workers and other Fetch-based runtimes. Intended as a
successor to [express-openapi-validator](https://github.com/cdimascio/express-openapi-validator)
that accepts its main options.

> **Status:** The core and Express, Fetch and Hono adapters support JSON, text and URL-encoded requests and JSON responses with simple path and query parameters and header credentials.

## Compatibility targets

- Node.js 22.12 and later, plus Bun, Deno and Cloudflare Workers
- ESM and CommonJS consumers
- TypeScript 5.0 and later, including `moduleResolution: "node"`
- Express 4 and 5

## Development

Requires Node.js 22.18+ (for tsdown) and pnpm. The package itself supports
Node 22.12+.

| Command              | What it does                                                   |
| -------------------- | -------------------------------------------------------------- |
| `pnpm install`       | Install dependencies                                           |
| `pnpm test`          | Run unit tests (vitest)                                        |
| `pnpm lint`          | Lint with type information (oxlint)                            |
| `pnpm format`        | Format files (oxfmt)                                           |
| `pnpm typecheck`     | Type-check with TypeScript 7                                   |
| `pnpm build`         | Build ESM, CJS and type declarations into `dist/` (tsdown)     |
| `pnpm check:package` | Check the packed package's exports and types (publint, attw)   |
| `pnpm check:old-ts`  | Compile a consumer against the built types with TypeScript 5.0 |
| `pnpm smoke`         | Load the built package from CJS and ESM, as consumers would    |
| `pnpm docs:dev`      | Serve the documentation site with live reload (VitePress)      |
| `pnpm docs:build`    | Build the documentation site; fails on dead links              |
| `pnpm verify`        | All of the above, in CI order                                  |

The script is called `verify` because `pnpm ci` is pnpm's own clean-install
command, not a script.

## Layout

```
src/core/     framework-independent validation
src/*.ts      entry points: index, express, fetch, hono
test/         unit tests (vitest)
test/smoke/   checks against the built package
docs/         documentation site (VitePress)
```

## Releases

### One-time setup

- In GitHub, restrict the `npm` environment to release tags matching `v*`.
  Protect `main` and release tags with rulesets. Require code owner review for
  workflow changes and restrict who can create, move or delete release tags.
- In [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/),
  select `blue2cat/openapi-http-validator`, workflow `release.yml` and
  environment `npm`. Allow only `npm stage publish`. Leave direct publishing
  and dist-tag management disabled. Require 2FA and disallow traditional tokens.

### Release a version

1. Update the version in `package.json` and merge the change into `main`.
2. Publish a stable GitHub Release from that commit with a matching tag such
   as `v0.1.0`. Drafts, prereleases and tag pushes alone do not trigger staging.
3. After CI passes, the workflow stages the tarball on npm. Review the version,
   contents and `latest` tag on npm before [approving with 2FA](https://docs.npmjs.com/staged-publishing/).
   Approval makes the version public.

## License

[MIT](LICENSE)
