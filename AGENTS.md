# Agent instructions

`openapi-http-validator` provides spec-first OpenAPI request and response
validation for Node.js, Bun, Deno and Cloudflare Workers. It has a
framework-agnostic core and adapters for Express and Fetch (with a Hono
wrapper). It is meant to replace
[express-openapi-validator](https://github.com/cdimascio/express-openapi-validator)
(EOV).

Status: 0.2.0. The core validates requests and responses, and the Express,
Fetch and Hono adapters are implemented. The public types are in
`src/core/types.ts` and `src/core/errors.ts`.

## Layout

| Path                    | Contents                                                            |
| ----------------------- | ------------------------------------------------------------------- |
| `src/*.ts`              | Public entry points: `index`, `express`, `fetch` and `hono`         |
| `src/core/`             | `createValidator`, public types, errors and request/response checks |
| `src/core/documents/`   | Loading, reference resolution and source document checks            |
| `src/core/schema/`      | Ajv compilation, OpenAPI keyword handling and issue conversion      |
| `src/core/schemas/`     | Bundled OpenAPI source schemas and their license                    |
| `src/core/parameters/`  | Parameter compilation, parsing and validation                       |
| `src/core/routing/`     | Base paths, path templates and operation matching                   |
| `src/core/http/`        | Header, cookie and media type helpers                               |
| `src/adapters/express/` | Document compatibility, file loading and response hooks for Express |
| `src/adapters/web/`     | Request and response handling shared by Fetch and Hono              |
| `src/adapters/shared/`  | Body reading and parsing shared by every adapter                    |

## Commands

The dev tools need Node 22.18+ and pnpm.

| Command                | Use                                                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `pnpm verify`          | Run before every commit: format check, lint, typecheck, tests, build, package checks, TS 5.0 check, smoke tests, docs build |
| `pnpm test`            | vitest                                                                                                                      |
| `pnpm lint`            | oxlint with type information                                                                                                |
| `pnpm format`          | oxfmt; rewrites files                                                                                                       |
| `pnpm typecheck`       | TypeScript 7 against both tsconfigs                                                                                         |
| `pnpm build`           | tsdown: ESM, CJS and `.d.ts` into `dist/`                                                                                   |
| `pnpm parity:update`   | Rerun the parity cases and rewrite `test/parity/ledger.json` from the results                                               |
| `pnpm parity:coverage` | List the EOV tests that no case ports yet. Fails until porting is done                                                      |
| `pnpm docs:dev`        | Serve the VitePress site in `docs/` with live reload                                                                        |
| `pnpm docs:build`      | Build the site. Fails on dead links                                                                                         |

`pnpm ci` is pnpm's own clean-install command, not a project script. Don't run
it to check the code.

## Commits

- Write one line that states the change concisely: imperative mood,
  capitalized, no trailing period. Aim for 50 characters; 72 is the limit.
- Put code in backticks: identifiers, file names, commands.
- Optionally add a blank line and at most 5 bullet lines on what changed and
  why.
- No AI trailers: no `Co-Authored-By` line for an agent, no "Generated with"
  line. The human author answers for their agent's work.

Example:

```
Add `ValidationError` with cross-copy `instanceof`

- Brand instances with `Symbol.for` so ESM and CJS copies agree
- Export `isValidationError` as a type guard
```

## Code rules

Most of these come from problems found in EOV. Ask before breaking one.

- `src/core/` imports no framework and no `node:*` module. It has to run on
  Bun, Deno and Workers. oxlint enforces this: add any new framework to the
  `src/core/**` override in `oxlint.config.ts`.
- Adapters import from the core, never the other way around. oxlint enforces
  this too.
- Never modify inputs. The core returns a validated copy of the request.
- No module-level mutable state. Treat options as read-only and never write
  defaults into the caller's object.
- Compile every validator at startup. Nothing compiles while handling a
  request.
- Follow the [OpenAPI version boundaries](CONTRIBUTING.md#openapi-versions).
  Resolve version differences at startup. Keep request and response
  validation independent of the source version.
- Key caches on what the spec declares, such as the operation and its declared
  media types. Never key on request data: EOV builds its keys from the
  request's `Content-Type` header, which probably lets a client grow the cache
  without limit.
- The public API uses this project's option names and error shape. Don't
  expose Ajv options, types or error messages.
- EOV compatibility lives in `src/express.ts` and `src/adapters/express/`
  only: EOV option names, legacy references, writing validated values back to
  `req`, and the synchronous `middleware()`.
- Errors are `ValidationError` with `issues: { in, path, code, message }[]`.
  `path` is a JSON Pointer. The `message` wording can change in any release, so
  code and tests match on `code`.
- Exported functions need explicit types, because `src/` builds with
  `isolatedDeclarations`.
- Relative imports end in `.ts`.
- Ask before adding a runtime dependency.

## Readability

Read [the TypeScript coding standards](CODING_STANDARDS.md) before writing
or modifying code. Apply them to new and changed code, including tests.

- Avoid method chains. Name intermediate values or use a `for...of` loop.
  Conventional assertion and framework APIs are exceptions.
- Keep one meaningful operation per statement. Separate nested calls when
  they hide the order of work.
- Use braces for control flow. Name complex conditions.
- Prefer early returns to deep nesting. Avoid nested ternaries.
- Use domain names such as `operation` and `parameter`. Use named options
  when multiple boolean arguments would be hard to tell apart.
- Keep a function's steps at the same level of detail. Give nontrivial
  steps names that explain their purpose.
- Keep private helpers near their callers. Name shared modules after the
  behavior they provide.
- Prefer straightforward functions to speculative abstractions.

## Function layout

A function should read as a short sequence of named steps. `handle` in
`src/express.ts` and `prepare` in `src/core/requests.ts` are examples.

- Split a function into phases, such as building the input, validating it
  and acting on the result. Put one blank line between phases and one after
  each guard clause that returns, throws or continues.
- Extract a step into a named function when the body runs past about 15
  lines without a blank line, or when one block handles its own concern.
  Put the helper after its caller and name it for what it returns or
  decides, as in `toHttpRequest`, `groupFields` and `compileFieldCheck`.
- Prefer helpers at module level to functions declared inside another
  function. Nest one only when it must capture state, such as the
  request-time function that a `compile` function returns.
- Return a new value instead of writing to a parameter's properties. oxlint
  enforces `no-param-reassign` with `props`.
- Name a condition that has more than two parts, as in
  `isLegacyStatusCall`. Use `&&` and `||` only for booleans. For an
  optional value, write `value === undefined ? undefined : read(value)`.
- When refactoring, keep behavior identical: the same errors in the same
  order, the same issue order and the same key order in returned objects.
  Run `pnpm verify` and check that `test/parity/ledger.json` is unchanged.

## Core naming

- Use `compile` for startup work that prepares reusable logic, such as
  `compileRouter`. Use `match` to select a declaration and `validate` to
  check a value at request time, as in `matchOperation` and `validateBody`.
- Use `resolve` to follow references or determine an effective value,
  `parse` to interpret serialized input and `normalize` to give equivalent
  values a common representation.
- Start predicate names with `is` or `has`.

## Comments

- Comment the reasons a reader can't get from the code: the OpenAPI rule,
  EOV behavior, framework quirk or constraint that a line handles. Don't
  restate the code.
- Name the source of a reason, such as "OpenAPI 3.0 ignores…", "RFC 6901…"
  or "Express 5…". Add only reasons you can confirm from the spec, the
  tests, `docs/` or git history. A guessed reason misleads more than no
  comment.
- Use JSDoc (`/** ... */`) when the comment should appear in IntelliSense
  where the item is used, such as on exported functions, types and their
  members. Use `//` for everything else.

## Compatibility rules

Backwards compatibility is a priority.

- The minimum runtime is Node 22.12 (`engines`). `@types/node` stays on `^22`
  and `lib` on `es2024`, so newer APIs fail the typecheck. Don't raise either
  without asking.
- Ship both ESM and CJS. CI runs the tests and smoke tests on Node 22.12.0, 22,
  24 and 26.
- Consumers on TypeScript 5.0+ must keep working: `pnpm check:old-ts` compiles
  a consumer against the built `.d.ts` files with TS 5.0.
- In the `exports` map in `package.json`, `types` comes first in every
  condition.
- A new entry point needs all of these updated: the `entry` map in
  `tsdown.config.ts`, `exports` and `typesVersions` in `package.json`,
  `test/smoke/require.cjs`, `test/smoke/import.mjs` and
  `test/smoke/ts/consumer.ts`. attw must pass in every column of
  `pnpm check:package`.
- The Express adapter supports Express 4 and 5.

## Tooling rules

- Tool configs are `<tool>.config.ts` files that use the tool's
  `defineConfig`. Don't add JSON rc files.
- oxlint flags go in `options` in `oxlint.config.ts`, not in the `lint`
  script, so editors lint the same way.
- `tsconfig.json` checks everything. `tsconfig.lib.json` adds
  `isolatedDeclarations` for `src/`, and tsdown reads it.
- Keep `--noEmit` on the `tsc` commands in `package.json`. When tsc can't parse
  a config it never sees `noEmit` and writes `.js` files next to the sources.
- `test/smoke/ts/` is compiled by TypeScript 5.0 and uses
  `moduleResolution: "node"`, which TS 7 removed. oxlint excludes it; keep it
  excluded.
- oxfmt is beta and pinned to an exact version. An upgrade can reformat files.
- VitePress is a 2.0 alpha and pinned to an exact version. An upgrade can
  break the site: read its changelog, then run `pnpm docs:build` and check
  the pages with `pnpm docs:dev`.
- Disable a lint rule only inline, with a reason:
  `/* oxlint-disable rule-name -- reason */`.
- `docs/` is a pnpm workspace package, so the site's dependencies stay out of
  the library's. VitePress only reads its config from
  `docs/.vitepress/config.ts`, so that file is exempt from the naming rule.
- pnpm fails an install when a new dependency has an install script nobody has
  approved or denied. Record the choice under `allowBuilds` in
  `pnpm-workspace.yaml` with `pnpm approve-builds`, and ask before allowing one.

## Tests

- vitest runs `test/**/*.test.ts`.
- Don't use fixed ports. Use supertest on an ephemeral port, or Hono's
  `app.request()`.
- Assert on an error's `code`, `in` and `path`, never on its message.
- EOV's tests are being ported as data cases in `test/cases/`, typed in
  `test/cases/types.ts`. `test/parity/parity.test.ts` runs every case on every
  applicable runner. EOV 5.7.1 on Express 4 and 5 is the oracle.
- A case's `from` names its EOV test exactly as `test/parity/eov-tests.json`
  lists it. Every case must pass on EOV. When we differ on purpose, set
  `differs` with the reason and what EOV does instead.
- `test/parity/ledger.json` records each case's result on each runner.
  Known mismatches must reproduce the recorded difference. Unexpected
  exceptions always fail. After adding cases or changing results, run
  `pnpm parity:update`, review the changes and commit the ledger.
- Fixtures copied from EOV go in `test/fixtures/eov/`, unchanged and at the
  same path they have under EOV's `test/`, so relative `$ref`s resolve. Specs
  that EOV's tests build in code go in `test/fixtures/eov/inline/` as YAML.

## Documentation

`docs/` holds the user-facing VitePress site. `docs/guide/` explains how to use
the package, and `docs/reference/` describes options, errors and adapters. The
nav and sidebar are in `docs/.vitepress/config.ts`.

- Whenever you add or change a user-facing feature, update `docs/` in the same
  pull request. User-facing means a new or changed export, option, default,
  issue code, adapter, supported runtime, or any behavior a user can observe.
  Add a page or section if none fits, and add new pages to the sidebar.
- Internal changes, such as refactors, tests and tooling, need no docs change.
- Document only what works. Don't describe planned behavior, and remove a
  "not implemented yet" note once the feature lands.
- When an option replaces an EOV option, name the EOV option.
- In examples, show issue `code`s, never `message` wording.

## Local notes

`build_docs/` is gitignored and holds the maintainer's planning notes. Read
`build_docs/README.md` if it exists. Don't commit anything there or link to it
from tracked files.
