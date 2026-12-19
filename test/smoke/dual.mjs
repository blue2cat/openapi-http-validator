// Dual package hazard: the ESM and CJS copies must recognize each other's errors.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import * as esm from 'openapi-http-validator';

const cjs = createRequire(import.meta.url)('openapi-http-validator');
assert.notEqual(esm.ValidationError, cjs.ValidationError, 'expected two separate copies');

const fromCjs = new cjs.ValidationError(400, []);
const fromEsm = new esm.ValidationError(400, []);
assert.ok(fromCjs instanceof esm.ValidationError, 'CJS error should be instanceof the ESM class');
assert.ok(fromEsm instanceof cjs.ValidationError, 'ESM error should be instanceof the CJS class');
assert.ok(esm.isValidationError(fromCjs));
assert.ok(cjs.isValidationError(fromEsm));

console.log(`dual: ok (Node ${process.version})`);
