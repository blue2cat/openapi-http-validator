// Loads the built package through its "exports" map, as a CommonJS consumer
// would. Plain Node only: CI runs it on versions the dev tools don't support.
'use strict';
const assert = require('node:assert/strict');
const pkg = require('oapi-validator');

assert.equal(typeof pkg.ValidationError, 'function');
assert.equal(typeof pkg.isValidationError, 'function');
assert.ok(pkg.isValidationError(new pkg.ValidationError(400, [])));
for (const subpath of ['express', 'fetch', 'hono']) require(`oapi-validator/${subpath}`);

// createValidator is still a stub: it must exist and reject, not throw.
assert.equal(typeof pkg.createValidator, 'function');
pkg.createValidator({ openapi: '3.1.0' }).then(
  () => assert.fail('the stub should reject'),
  (err) => {
    assert.match(err.message, /not implemented/);
    console.log(`require: ok (Node ${process.version})`);
  },
);
