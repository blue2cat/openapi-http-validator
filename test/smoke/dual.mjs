// An app can end up loading both the ESM and the CJS copy of this package
// (the "dual package hazard"). Errors from one copy must still be
// recognized by the other.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as esm from 'oapi-validator';

const cjs = createRequire(import.meta.url)('oapi-validator');
assert.notEqual(esm.ValidationError, cjs.ValidationError, 'expected two separate copies');

const fromCjs = new cjs.ValidationError(400, []);
const fromEsm = new esm.ValidationError(400, []);
assert.ok(fromCjs instanceof esm.ValidationError, 'CJS error should be instanceof the ESM class');
assert.ok(fromEsm instanceof cjs.ValidationError, 'ESM error should be instanceof the CJS class');
assert.ok(esm.isValidationError(fromCjs));
assert.ok(cjs.isValidationError(fromEsm));

console.log(`dual: ok (Node ${process.version})`);
