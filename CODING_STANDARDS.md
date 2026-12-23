# TypeScript coding standards

Write for the next contributor who needs to change the behavior. They should
be able to read a function from top to bottom, see where it makes decisions
and tell which values it changes.

Apply these standards to new and changed code, including tests and tooling.
Keep unrelated cleanup separate. Preserve correctness and compatibility
when simplifying existing code.

## Make each step visible

Avoid method chains. Give each transformation a name or use a loop. Breaking
a chain across lines still leaves the reader tracking several unnamed values.

For example, this parity check finds Express-only cases that also run on
the core.

**Avoid**

```ts
const misplaced = cases.filter((c) => c.express && appliesTo(c, 'core')).map((c) => c.id);
```

**Prefer**

```ts
const misplacedIds: string[] = [];

for (const testCase of cases) {
  if (!testCase.express) {
    continue;
  }

  if (appliesTo(testCase, 'core')) {
    misplacedIds.push(testCase.id);
  }
}
```

The loop preserves the original order and checks the runner only for
Express cases. The result name tells the reader what a failing test prints.

The same rule applies to strings, promises and other values. When the
steps have distinct meanings, name the intermediate values.

```ts
const trimmedName = headerName.trim();
const normalizedName = trimmedName.toLowerCase();
```

- Keep one meaningful operation per statement. Separate nested calls that
  hide parsing, lookup, validation or side effects.
- Return a simple result directly. Skip temporary variables that add no
  information.
- Property access such as `operation.requestBody?.content` is fine.
- Keep conventional assertion and framework syntax such as
  `expect(misplacedIds).toEqual([])` and `request(app).get('/pets').expect(200)`.
  Keep data preparation outside these calls.

## Choose the simplest collection operation

| Intent                                          | Preferred form        |
| ----------------------------------------------- | --------------------- |
| Transform each item                             | A single `map`        |
| Select a subset                                 | A single `filter`     |
| Find the first match                            | `find`                |
| Check whether any or all items match            | `some` or `every`     |
| Branch, accumulate, stop early or combine steps | `for...of`            |
| Work with neighboring positions or index ranges | An indexed `for` loop |

Prefer `for...of` to `forEach`. Avoid `reduce`, `flatMap` and nested callbacks
when a loop makes the result easier to follow. A short predicate can stay
inline.

```ts
const hasRequiredParameter = parameters.some((parameter) => parameter.required);
```

When combining passes, check whether the order of callbacks, mutations or
errors matters. Filtering every item before parsing any of them can behave
differently from filtering and parsing one item at a time.

## Keep control flow shallow

- Use braces for every control-flow block.
- Handle missing inputs and exceptional cases early. Use `continue` to skip
  irrelevant items. Omit `else` after a return or throw.
- Use a simple ternary for a choice between two values. Never nest ternaries.
- Use `if` for conditional work. Avoid assignments in conditions and side
  effects hidden behind `&&` or `||`.
- Name complicated conditions after the rule they express. Prefer positive
  predicates and avoid double negatives.
- Use an exhaustive `switch` when behavior depends on a union of known cases.

Distinguish absence from a valid falsy value. For example, a request may
explicitly supply an empty string. A truthiness check would treat it as
missing.

```ts
function isMissingRequiredValue(required: boolean, value: unknown): boolean {
  return required && value === undefined;
}
```

Use `??` for defaults when both `null` and `undefined` mean absent. Check
explicitly for `undefined` when `null` has its own meaning.

## Name the domain concept

Use `parameter`, `operation` and `mediaType` over abbreviations like `p`,
`op` and `mt`. Use plural nouns for collections and singular nouns for
items. Keep familiar abbreviations such as `id`, `url` and `json`.

Use camelCase for values and functions, PascalCase for types and classes,
and kebab-case for file names. Start predicates with `is` or `has`.

| Verb        | Meaning                                            | Example               |
| ----------- | -------------------------------------------------- | --------------------- |
| `compile`   | Prepare reusable logic at startup                  | `compileRouter`       |
| `match`     | Select a declaration                               | `matchOperation`      |
| `resolve`   | Follow a reference or determine an effective value | `resolveSchema`       |
| `parse`     | Interpret serialized input                         | `parseParameter`      |
| `normalize` | Give equivalent values a common representation     | `normalizeHeaderName` |
| `validate`  | Check a value against rules                        | `validateBody`        |
| `create`    | Construct an instance                              | `createValidator`     |
| `format`    | Produce a readable representation                  | `formatIssue`         |
| `collect`   | Gather related values                              | `collectIssues`       |

## Design functions around one task

Keep the steps in a function at the same level of detail. A reader following
request validation should see operation matching, parameter validation and
body validation together. Put the details of decoding a parameter near the
code that validates parameters.

- Extract a named function when a step expresses a distinct rule. Keep
  private helpers near their callers.
- Keep obvious inputs positional. Use named options for multiple booleans
  or arguments that are easy to swap. Avoid positional `undefined` placeholders.
- Prefer plain functions for stateless work. Use a class when identity,
  state or lifecycle matters.
- Avoid forwarding wrappers and abstractions for hypothetical use cases.
  Share logic when the callers follow the same rule and should change together.
- Name modules after behavior, such as `json-pointer.ts`. Avoid catch-all
  files like `utils.ts`. Export only what other modules need.

### When to take a second look

Review functions over 40 lines, more than three positional arguments,
more than two levels of control-flow nesting, callbacks over five lines
and files over 400 lines. These are review prompts. Keep cohesive code
together when splitting it would force readers to jump between helpers.

## Let types explain the contract

- Explicitly type exported functions for `isolatedDeclarations`. Give
  substantial private functions clear return types. Infer obvious locals.
- Use domain types for known structures and `unknown` for untrusted input.
  Narrow before use. Avoid `any`, non-null assertions and casts that bypass
  checks. A type assertion performs no runtime validation.
- Use `readonly` for caller-owned inputs. Use `satisfies` to check an object
  while preserving its inferred details.
- Prefer simple types to complex mapped or conditional types. Use
  `import type` for type-only imports and end relative imports in `.ts`.

When fields depend on one another, express the relationship with a
discriminated union. For example, a parser can return a value on success
and issues on failure. Checking `result.ok` tells TypeScript which field
is available.

```ts
type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };
```

## Keep ownership and cost visible

Default to `const`. Use `let` for changing state and avoid `var`. A locally
owned array can accumulate issues with `push`. Leave caller-owned values
unchanged. Object spread copies only the top level, so check ownership
before updating nested values.

Keep mutable state out of module scope. Compile validators at startup.
Key caches by declarations in the OpenAPI document. A request header can
take arbitrarily many values and must never grow a cache.

Avoid repeated work in request handling. Measure before introducing a
more complicated optimization and document the constraint it addresses.

## Make asynchronous work and failures explicit

Use `async` and `await` for dependent steps. Use `Promise.all` when independent
tasks should run concurrently. Avoid asynchronous `forEach` callbacks because
the caller cannot await their completion through `forEach`.

Catch errors where the code can recover or add context. Keep the protected
operation clear, preserve the cause when wrapping an error and never silently
discard a failure.

Fail early on invalid configuration. Report request and response validation
failures through `ValidationError`. Keep implementation-specific errors out
of the public contract.

## Write tests as examples of behavior

Give each test a behavior-oriented name. Separate setup, execution and
assertions with blank lines. Keep the input and expected outcome visible.
Use table-driven cases when only the inputs and expectations change.

Assert on the issue location, JSON Pointer and stable code. Message wording
can change between releases.

```ts
expect(issue).toMatchObject({
  in: 'query',
  path: '/limit',
  code: 'required',
});
```

Keep assertions simple. Computing expected values with the implementation
under test can reproduce the same bug on both sides of the assertion.

## Comments and formatting

Explain a constraint, compatibility decision or non-obvious tradeoff, such
as the OpenAPI rule, EOV behavior or framework quirk that a line handles.
Much of this code exists for reasons like these, and the code alone can't
show them. Remove comments that repeat the code. Use JSDoc for information
readers need in IntelliSense and `//` for implementation details.

Separate a function's phases with blank lines, for example building the
input, validating it and acting on the result. Put a blank line after a
guard clause that returns, throws or continues, unless its block ends
there. When a function body runs for more than about 15 lines without a
break, look for a step to name and extract.

Let oxfmt handle mechanical formatting. Run `pnpm verify` before
committing.

## Review checklist

- Can a reader follow the order of work without unpacking chains or nested calls?
- Do names explain the decisions and the contents of intermediate values?
- Does each function have one purpose and a clear contract?
- Are missing values, input ownership and failure paths explicit?
- Do tests demonstrate observable behavior and produce useful failures?
- Can any abstraction be removed without losing a meaningful concept?

## Further reading

These are project conventions. The following references explain the broader
tradeoffs behind them.

- [Google TypeScript Style Guide](https://google.github.io/styleguide/tsguide.html)
  covers naming, types and language features.
- [TypeScript Handbook on narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)
  explains how control flow refines types.
- [MDN on reduce](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/reduce)
  discusses readability and alternatives for accumulation.
- [Google's code review guidance](https://google.github.io/eng-practices/review/reviewer/looking-for.html)
  covers complexity, tests and maintainability.
