// Loads the built CommonJS files by package name, through package.json
// "exports", the way a CommonJS consumer would. CI runs this on every
// supported Node version, including ones the dev tools can't run on.
'use strict';
const assert = require('node:assert/strict');
const pkg = require('oapi-validator');

assert.equal(typeof pkg.ValidationError, 'function');
assert.equal(typeof pkg.isValidationError, 'function');
assert.ok(pkg.isValidationError(new pkg.ValidationError(400, [])));
for (const subpath of ['express', 'fetch', 'hono']) require(`oapi-validator/${subpath}`);

console.log(`require: ok (Node ${process.version})`);
