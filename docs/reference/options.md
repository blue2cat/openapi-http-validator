---
title: Validation options
description: 'Every openapi-http-validator option and its default: request and response checks, security, routing, formats, external references and body limits.'
---

# Options

Pass options as the second argument to `createValidator` or `createMiddleware`.
Express takes a single object with `apiSpec` and the same options.

```js
const options = {
  validateRequests: { allowUnknownQueryParameters: true },
  validateResponses: true,
  validateFormats: 'full',
};
```

Unknown options and invalid values raise a `TypeError` at startup.

## Validation

| Option              | Default  | Purpose                                                                                             |
| ------------------- | -------- | --------------------------------------------------------------------------------------------------- |
| `validateRequests`  | `true`   | Check parameters and request bodies. Set to `false` to keep only routing and security for requests. |
| `validateResponses` | `false`  | Check response status, headers and body.                                                            |
| `validateSecurity`  | `true`   | Check credential presence. Supply [handlers](../guide/authentication.md) to authenticate.           |
| `validateSpec`      | `true`   | Check the document against the OpenAPI schema at startup.                                           |
| `validateFormats`   | `'fast'` | Choose how strictly to check [formats](#formats).                                                   |

### Request and response options

Pass an object in place of `true` to enable validation with these settings.
Configure each direction independently.

| Option                        | Default | Purpose                                                                                                       |
| ----------------------------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| `allowUnknownQueryParameters` | `false` | Accept undeclared query parameters. Requests only.                                                            |
| `coerceBody`                  | `false` | Convert body values to declared types. Use `'array'` to also wrap single values or unwrap single-item arrays. |
| `removeAdditionalProperties`  | `false` | Remove disallowed properties from the validated copy.                                                         |
| `collectAllIssues`            | `false` | Collect multiple issues. This can be expensive for large invalid inputs.                                      |

The operation extension `x-eov-allow-unknown-query-parameters` overrides
`allowUnknownQueryParameters`. Routing and unsupported request media types
still stop validation immediately with `collectAllIssues` enabled.

Every enabled `removeAdditionalProperties` mode removes read-only fields from requests
and write-only fields from responses. Choose how to handle extra properties.

| Value       | Extra properties removed                                    |
| ----------- | ----------------------------------------------------------- |
| `true`      | Those forbidden by `additionalProperties: false`            |
| `'failing'` | Also those that fail an `additionalProperties` schema       |
| `'all'`     | All undeclared properties, even when the schema allows them |

## Routing

Match your router's path handling. A difference in decoding, case or
trailing slashes can let a skipped request reach a documented handler.

| Option                | Default                 | Purpose                                                                      |
| --------------------- | ----------------------- | ---------------------------------------------------------------------------- |
| `ignorePaths`         | Unset                   | Skip all checks for paths matching a regular expression or predicate.        |
| `ignoreUndocumented`  | `false`                 | Pass through undocumented paths and methods instead of returning 404 or 405. |
| `caseSensitivePaths`  | `true`, Express `false` | Distinguish `/Pets` from `/pets`.                                            |
| `strictTrailingSlash` | `false`                 | Distinguish `/pets/` from `/pets`.                                           |
| `wildcardPaths`       | `false`                 | Allow `{name}*`, `{name}(*)` and `*name` to match the rest of a path.        |

## External references

For document objects, set `documentUrl` to the document's URL so relative
`$ref` values resolve correctly. Supply an async `readDocument(url)` that
returns the parsed document. Restrict the URLs it can load, including
redirect targets. Without a reader, external references fail at startup.

Express loads local references relative to the supplied file when
`apiSpec` is a file path. Dynamic references are unsupported.

A referenced file can hold only part of a document. If it has no `info`,
the validator checks only the parts you reference, even when the file
declares an `openapi` version. References to templated paths can keep their
braces, as in `paths.yaml#/paths/~1pets~1{id}`.

## Formats

`validateFormats` accepts `'fast'` or `true` for standard checks, `'full'`
for stricter checks such as calendar dates, and `false` to disable all
format checks. Unknown formats are ignored.

Use `customFormats` to add or replace checks. Functions must be synchronous and
return `true` to accept a value.

```ts
const validator = await createValidator(spec, {
  customFormats: {
    'product-code': /^[A-Z]{3}-[0-9]{4}$/,
    even: { type: 'number', validate: (value) => value % 2 === 0 },
  },
});
```

## Adapter options

| Option                      | Applies to     | Default | Purpose                                                                                    |
| --------------------------- | -------------- | ------- | ------------------------------------------------------------------------------------------ |
| `maxRequestBodyBytes`       | All adapters   | 1 MiB   | Limit request bytes read by the adapter.                                                   |
| `maxResponseBodyBytes`      | Fetch and Hono | 1 MiB   | Limit bytes buffered per checked response.                                                 |
| `resolveHandler`            | Express        | Off     | [Resolve a handler for each operation](../guide/express.md#operation-handlers) at startup. |
| `useRequestUrl`             | Express        | `false` | Match [mounted routes](../guide/express.md#mounted-routers) using `req.url`.               |
| `writeBack`                 | Express        | `false` | Copy validated values to the request.                                                      |
| `validateResponses.onError` | Express        | Unset   | [Handle invalid responses](../guide/express.md#responses) before sending them.             |

## Migrating from 0.1.0

Rename these options when upgrading from `openapi-http-validator` 0.1.0.
The old names raise a `TypeError` at startup. Values and defaults stay the same.

| Previous name      | New name                     |
| ------------------ | ---------------------------- |
| `requests`         | `validateRequests`           |
| `responses`        | `validateResponses`          |
| `security`         | `validateSecurity`           |
| `baseUrl`          | `documentUrl`                |
| `formats`          | `customFormats`              |
| `allErrors`        | `collectAllIssues`           |
| `removeAdditional` | `removeAdditionalProperties` |
| `maxBodyBytes`     | `maxRequestBodyBytes`        |
| `maxResponseBytes` | `maxResponseBodyBytes`       |

Update nested options in both directions. For example, `requests.allErrors`
becomes `validateRequests.collectAllIssues`, and Express's `responses.onError`
becomes `validateResponses.onError`. Leave the `responses` and `security`
fields in your OpenAPI document unchanged.
