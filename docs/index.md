---
layout: landing
sidebar: false

hero:
  name: openapi-http-validator
  text: Validate HTTP traffic against your <span class="accent">OpenAPI document</span>
  tagline: Requests and responses, on Express, Hono, Bun, Deno and Cloudflare Workers.
  actions:
    - theme: brand
      text: Read the guide
      link: /guide/
    - theme: alt
      text: Error reference
      link: /reference/errors
    - theme: alt
      text: View on GitHub
      link: https://github.com/blue2cat/openapi-http-validator

# The shape of a `ValidationError`, as the error reference describes it.
sample:
  status: 400
  issues:
    - { in: query, path: /limit, code: type }
    - { in: query, path: /debug, code: unknown_parameter }
    - { in: body, path: /items/0/name, code: required }

features:
  - icon: <svg viewBox="0 0 24 24"><path d="M8 4Q5.5 4 5.5 6.5v3Q5.5 12 3.5 12q2 0 2 2.5v3Q5.5 20 8 20M16 4q2.5 0 2.5 2.5v3q0 2.5 2 2.5-2 0-2 2.5v3Q18.5 20 16 20M9.5 9h5M9.5 12h5M9.5 15h3"/></svg>
    title: Stable issue codes
    details: Each issue in a <code>ValidationError</code> has a stable <code>code</code>, a location and a JSON Pointer. Match on codes, not messages.
    link: /reference/errors
  - icon: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z"/></svg>
    title: Runtime-neutral core
    details: The core imports no framework and no Node.js module. It runs on Node.js 22.12+, Bun, Deno and Cloudflare Workers.
    link: /guide/#compatibility
  - icon: <svg viewBox="0 0 24 24"><rect x="8" y="8" width="13" height="13" rx="2.5"/><path d="M16 8V5.5A2.5 2.5 0 0 0 13.5 3h-8A2.5 2.5 0 0 0 3 5.5v8A2.5 2.5 0 0 0 5.5 16H8"/></svg>
    title: ESM and CommonJS
    details: Both builds ship, and <code>isValidationError</code> accepts errors from either one.
    link: /reference/errors#checking-for-a-validationerror
  - icon: <svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 9h8M12 9v8"/></svg>
    title: TypeScript 5.0 and later
    details: 'The published types compile with TypeScript 5.0, even under <code>moduleResolution: "node"</code>.'
    link: /guide/#compatibility
---

::: warning Early development
The core and Express adapter validate JSON requests and responses and check header credentials.
See the [current limits](/guide/#current-limits) before using it.
The Fetch and Hono entry points are empty.
:::
