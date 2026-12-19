# Ajv registration experiment

Run `pnpm test test/ajv` for the behavior checks and `pnpm measure:ajv` to build
and run the probe in ESM and CJS. Both builds import Ajv as an external
dependency. The probe exercises the same schema registration code as the core. Only the tests and measurement script stay outside the published package.

## Scope

The tested dialect is JSON Schema draft 2020-12 in OpenAPI 3.1 documents
and external schemas. Unknown keywords are tolerated and formats are
disabled in the probe. The probe does not implement OpenAPI-specific vocabularies,
custom dialects, older drafts or OpenAPI 3.0 conversion.

- Discovery supplies schema entry points and resolves enough references to
  load external files. Ajv owns instance validation and dynamic scope.
  Discovery checks that an anchor exists. Ajv rejects duplicate anchors.
- Register standalone schemas by retrieval URL. Redirect static references
  to a standalone root anchor to the root because Ajv skips that anchor
  when indexing subschemas.
- For whole and partial OpenAPI files, register one container per URL.
  Putting discovered schemas under `$defs` keeps arbitrary map keys such
  as `id` out of keyword positions and excludes unrelated examples.
  Redirect source pointers during URI resolution. A pointer into an
  existing schema reuses its registered subtree, preserving nested IDs.
- Local named `$dynamicRef` recursion works, including an override reached
  through a static cross-file `$ref`. Ajv rejects non-fragment dynamic
  references at compilation even when the loader can fetch them.
  Dynamic pointers, empty fragments and targets without a matching
  dynamic anchor are outside the supported subset. Ajv can fall back to
  the current validator, so a production compiler must guard these forms.
- Use a separate context per schema view and mutation/error policy.
  Validate a private copy in a property so primitive coercion is observable.
  Defaults on nested properties work. A default behind a root `$ref`
  cannot fill a missing wrapper property.

## Startup baseline

One local run with Node 24.19.0 and Ajv 8.20.0. Times include loading,
registration and compilation. Heap deltas use forced GC with validators
still live. The large input is constructed before measurement. The chain
uses an in-memory reader and runs second in each process. These numbers
are observations, not thresholds.

| Build | Input                        |  Load | Total startup | Retained heap |
| ----- | ---------------------------- | ----: | ------------: | ------------: |
| ESM   | 1,000 component validators   | 12 ms |        645 ms |      7.33 MiB |
| CJS   | 1,000 component validators   | 12 ms |        636 ms |      7.31 MiB |
| ESM   | 100 external files in series | 23 ms |         66 ms |      0.66 MiB |
| CJS   | 100 external files in series | 22 ms |         65 ms |      0.66 MiB |
