---
layout: landing
title: openapi-http-validator
titleTemplate: OpenAPI validation for Node.js
description: Validate HTTP requests and responses against your OpenAPI 3.0 or 3.1 document in Express, Hono or any Fetch handler.
sidebar: false

hero:
  name: openapi-http-validator
  text: Validate requests and responses with <span class="accent">OpenAPI</span>
  tagline: Use your OpenAPI 3.0 or 3.1 document in Express, Hono or any Fetch handler.
  actions:
    - theme: brand
      text: Get started
      link: /guide/
    - theme: alt
      text: Options
      link: /reference/options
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

stacks:
  Runtimes:
    - { name: Node.js, icon: nodedotjs, link: /guide/#compatibility }
    - { name: Bun, icon: bun, link: /guide/fetch }
    - { name: Deno, icon: deno, link: /guide/fetch }
    - { name: Cloudflare Workers, icon: cloudflareworkers, link: /guide/fetch }
  Integrations:
    - { name: Express, icon: express, link: /guide/express }
    - { name: Hono, icon: hono, link: /guide/hono }
    - { name: Fetch, icon: fetch, link: /guide/fetch }

features:
  - icon: <svg viewBox="0 0 24 24"><path d="M8 4Q5.5 4 5.5 6.5v3Q5.5 12 3.5 12q2 0 2 2.5v3Q5.5 20 8 20M16 4q2.5 0 2.5 2.5v3q0 2.5 2 2.5-2 0-2 2.5v3Q18.5 20 16 20M9.5 9h5M9.5 12h5M9.5 15h3"/></svg>
    title: Request validation
    details: Read path, query, header and cookie values in the types your API declares.
    link: /reference/validation
  - icon: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z"/></svg>
    title: Framework support
    details: Add middleware to your app or call the validator directly with plain JavaScript objects.
    link: /guide/#choose-an-integration
  - icon: <svg viewBox="0 0 24 24"><rect x="8" y="8" width="13" height="13" rx="2.5"/><path d="M16 8V5.5A2.5 2.5 0 0 0 13.5 3h-8A2.5 2.5 0 0 0 3 5.5v8A2.5 2.5 0 0 0 5.5 16H8"/></svg>
    title: Response validation
    details: Check the status, headers and body before sending a response.
    link: /reference/validation#responses
  - icon: <svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 9h8M12 9v8"/></svg>
    title: Structured errors
    details: Identify the field that failed and use its issue code to explain what went wrong.
    link: /reference/errors
---

<!--@include: ./.vitepress/snippets/install.md-->
