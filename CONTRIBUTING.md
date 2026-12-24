# Contributing to openapi-http-validator

For suspected vulnerabilities, follow the [security policy](SECURITY.md).
For other bugs, a small OpenAPI document and a single failing request or
response usually make the best starting point.

## Getting started

1. Install Node.js 22.18 or later and pnpm.
2. Create a branch from the latest `main` in your fork or local clone.
3. Run `pnpm install --frozen-lockfile`, then `pnpm test`.

See [Development](#development) for individual checks. Run
`pnpm verify` before each commit. If formatting fails, run `pnpm format`
and review the diff.

## Writing TypeScript

Follow the [TypeScript coding standards](CODING_STANDARDS.md) for new and
changed code, including tests. Keep unrelated cleanup in a separate change.

## Changing validation behavior

- Add a test that demonstrates the behavior. For validation issues, assert
  on `code`, `in` and the JSON Pointer `path`. Message wording can change.
- Keep the core independent of frameworks and Node.js APIs. Return a
  validated copy and leave caller inputs unchanged.
- Compile validators at startup. Derive cache keys from the OpenAPI document
  so incoming requests cannot grow the cache without limit.
- Discuss new runtime dependencies and changes to the public API in an
  issue before starting work.

### OpenAPI versions

Treat each OpenAPI version as an input format. Compile the declarations
that affect validation directly into the rules the runtime needs. Converting
the entire document to one OpenAPI version would tie every consumer to
that version and could lose information from newer versions.

- **Loading and source validation** — Preserve the original documents and
  track the effective OpenAPI version, source URL and JSON Pointer for
  each declaration. Check the source against its own version before
  normalizing schemas.
- **Reference resolution** — Apply the source version's rules when
  deciding which references to follow. For example, skip siblings of a
  3.0 schema reference and visit applicable siblings in 3.1.
- **Schema normalization** — Translate schema keywords such as 3.0
  `nullable` into equivalent constraints for the JSON Schema dialect used
  by the validator. Choose that dialect independently of the OpenAPI
  versions accepted as input.
- **Operation compilation** — Resolve defaults and compile routes,
  parameter parsers, body validators and response rules at startup.
  Share compilation logic where versions agree.
- **Request and response validation** — Use the compiled rules. Keep
  OpenAPI version checks and interpretation of source fields out of
  request handling.

When adding a version, test that equivalent declarations across versions
produce the same validation results. Extend the runtime only when a new
feature requires new behavior. For example, another way to declare an HTTP
method belongs in operation discovery. A new parameter serialization
format may need a new parser, selected at startup.

## Porting express-openapi-validator tests

Add a case under `test/cases/` using the exact upstream test name from
`test/parity/eov-tests.json` as its `from` value. Keep copied fixtures under
`test/fixtures/eov/` at their original paths relative to the upstream
`test/` directory so relative references resolve.

Cases must pass against express-openapi-validator on Express 4 and 5.
Use `runners: expressRunners` for Express-only cases so both versions run
against our adapter and the upstream middleware. Our runners check `expect`.
Use `differs` to explain intentional differences and give the upstream
runners their own expectation.
When adding cases or making previously failing cases pass, run
`pnpm parity:update`, review the changes and commit `test/parity/ledger.json`.

The ledger records HTTP differences as `mismatch:` followed by the fields
that differ and their observed values. A different mismatch or an unexpected
pass fails the test. Use `startupError` on a case to check a specific
`DocumentError` code during compilation. Other runner exceptions fail the
suite. A runner outside a case's scope gets `n/a`. A runner that lacks a
required feature gets `unsupported:` followed by the reason.

The updater refuses incomplete results, oracle failures and regressions from
`pass`. Investigate a regression first. For an intentional change, review
and edit the affected ledger entry before rerunning the updater.

## Updating the documentation

The documentation site lives in `docs/`. When a change affects users, such
as a new option, issue code or adapter, update the matching page in the same
pull request. Preview it with `pnpm docs:dev`. `pnpm docs:build` fails on
dead links.

Give each page a `title` and `description` in its frontmatter. Search
engines and link previews show them. The sidebar and heading are separate.

The build also publishes each sidebar page as Markdown, such as
`/guide/express.md`, and lists them in `/llms.txt` for AI agents. The list
uses the sidebar's order and each page's `title` and `description`.

Set `DOCS_URL` to the public site URL when building for deployment, such as
`DOCS_URL=https://docs.example.com pnpm docs:build`. It adds canonical links,
the share image, `sitemap.xml` and `robots.txt`, and sets the base path when
the URL has one. Build from a full git clone so the sitemap's dates are right.

## Opening a pull request

Target `main` and explain the behavior change and how you tested it.
Use a short imperative commit subject, such as "Add query parameter tests".
Mention any compatibility implications for existing users.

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

To run the Bun integration and package smoke tests, install Bun (CI uses
1.5.0), then run `pnpm build` and `pnpm test:bun`. The suite uses the built
package and opens temporary HTTP servers on the loopback interface.
It runs separately from `pnpm verify`.

The script is called `verify` because `pnpm ci` is pnpm's own clean-install
command, not a script.

## Layout

```
src/*.ts      entry points: index, express, fetch, hono
src/core/     framework-independent validation
src/adapters/ private code behind the Express, Fetch and Hono entry points
test/         unit tests (vitest)
test/smoke/   checks against the built package
docs/         documentation site (VitePress)
```
