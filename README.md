# openapi-http-validator

Spec-first OpenAPI request and response validation for Express, Hono, Bun,
Deno, Cloudflare Workers and other Fetch-based runtimes. Intended as a
successor to [express-openapi-validator](https://github.com/cdimascio/express-openapi-validator)
that accepts its main options.

> **Status:** early scaffold. Nothing validates yet.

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
| `pnpm verify`        | All of the above, in CI order                                  |

The script is called `verify` because `pnpm ci` is pnpm's own clean-install
command, not a script.

## Layout

```
src/core/     framework-independent validation
src/*.ts      entry points: index, express, fetch, hono
test/         unit tests (vitest)
test/smoke/   checks against the built package
```

## Releases

Before the first automated release, configure npm to trust `release.yml` in
`blue2cat/openapi-http-validator` for publishing. This grants repository writers
the ability to publish by modifying the workflow.

Update the version in `package.json` and merge the change into `main`. Publish a
stable GitHub Release from that commit with a matching tag such as `v0.1.0`.
The release workflow runs CI and publishes the tested build to npm under
`latest` using [trusted publishing](https://docs.npmjs.com/trusted-publishers/).
Drafts, prereleases and tag pushes alone do not publish to npm.

## License

[MIT](LICENSE)
