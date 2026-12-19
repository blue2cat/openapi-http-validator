# Contributing to openapi-http-validator

For suspected vulnerabilities, follow the [security policy](SECURITY.md).
For other bugs, a small OpenAPI document and a single failing request or
response usually make the best starting point.

## Getting started

1. Install Node.js 22.18 or later and pnpm.
2. Create a branch from the latest `main` in your fork or local clone.
3. Run `pnpm install --frozen-lockfile`, then `pnpm test`.

See the [README](README.md#development) for individual checks. Run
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

## Porting express-openapi-validator tests

Add a case under `test/cases/` using the exact upstream test name from
`test/parity/eov-tests.json` as its `from` value. Keep copied fixtures under
`test/fixtures/eov/` at their original paths relative to the upstream
`test/` directory so relative references resolve.

Cases must pass against express-openapi-validator on Express 4 and 5.
Use `differs` to explain intentional differences and the upstream behavior.
When adding cases or making previously failing cases pass, run
`pnpm parity:update`, review the changes and commit `test/parity/ledger.json`.
Investigate any new failures before submitting.

## Updating the documentation

The documentation site lives in `docs/`. When a change affects users, such
as a new option, issue code or adapter, update the matching page in the same
pull request. Preview it with `pnpm docs:dev`. `pnpm docs:build` fails on
dead links.

## Opening a pull request

Target `main` and explain the behavior change and how you tested it.
Use a short imperative commit subject, such as "Add query parameter tests".
Mention any compatibility implications for existing users.
