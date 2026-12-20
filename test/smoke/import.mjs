import assert from 'node:assert/strict';

import {
  DocumentError,
  ValidationError,
  createValidator,
  isValidationError,
} from 'openapi-http-validator';
import * as express from 'openapi-http-validator/express';
import * as fetchAdapter from 'openapi-http-validator/fetch';
import * as hono from 'openapi-http-validator/hono';

assert.equal(typeof ValidationError, 'function');
assert.equal(typeof DocumentError, 'function');
assert.ok(isValidationError(new ValidationError(400, [])));
assert.equal(typeof express.middleware, 'function');
assert.equal(typeof fetchAdapter.createMiddleware, 'function');
assert.equal(typeof hono.createMiddleware, 'function');

const validator = await createValidator({
  openapi: '3.1.0',
  info: { title: 'Smoke', version: '1' },
  paths: { '/ping': { get: { responses: { 200: { description: 'OK' } } } } },
});
assert.equal(validator.match('GET', '/ping').kind, 'matched');

console.log(`import: ok (Node ${process.version})`);
