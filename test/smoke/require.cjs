// Plain Node only: CI runs this on versions the dev tools don't support.
'use strict';
const assert = require('node:assert/strict');
const pkg = require('openapi-http-validator');

assert.equal(typeof pkg.DocumentError, 'function');
assert.equal(typeof pkg.ValidationError, 'function');
assert.equal(typeof pkg.isValidationError, 'function');
assert.ok(pkg.isValidationError(new pkg.ValidationError(400, [])));
const express = require('openapi-http-validator/express');
const fetchAdapter = require('openapi-http-validator/fetch');
const hono = require('openapi-http-validator/hono');
assert.equal(typeof express.middleware, 'function');
assert.equal(typeof fetchAdapter.createMiddleware, 'function');
assert.equal(typeof hono.createMiddleware, 'function');

assert.equal(typeof pkg.createValidator, 'function');
void pkg
  .createValidator({
    openapi: '3.1.0',
    info: { title: 'Smoke', version: '1' },
    paths: { '/ping': { get: { responses: { 200: { description: 'OK' } } } } },
  })
  .then((validator) => {
    assert.equal(validator.match('GET', '/ping').kind, 'matched');
    console.log(`require: ok (Node ${process.version})`);
  });
