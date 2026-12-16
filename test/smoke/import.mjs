// Loads the built ES modules by package name, through package.json
// "exports", the way an ESM consumer would.
import assert from 'node:assert/strict';
import { ValidationError, createValidator, isValidationError } from 'oapi-validator';
import * as express from 'oapi-validator/express';
import * as fetchAdapter from 'oapi-validator/fetch';
import * as hono from 'oapi-validator/hono';

assert.equal(typeof ValidationError, 'function');
assert.ok(isValidationError(new ValidationError(400, [])));
for (const mod of [express, fetchAdapter, hono]) assert.equal(typeof mod, 'object');

// createValidator is still a stub: it must exist and reject, not throw.
await assert.rejects(createValidator({ openapi: '3.1.0' }), /not implemented/);

console.log(`import: ok (Node ${process.version})`);
