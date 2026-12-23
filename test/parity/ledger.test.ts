import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { expect, it, onTestFinished } from 'vitest';

import { DocumentError } from '../../src/index.ts';
import type { Case } from '../cases/types.ts';
import { checkCase, runCase } from './compare.ts';
import type { Outcome } from './helpers.ts';
import { type Ledger, readLedger, updateLedger } from './ledger.ts';
import { startupRejection } from './runners/startup.ts';

const example: Case = {
  id: 'example',
  from: 'example',
  spec: 'example.yaml',
  request: { method: 'GET', url: '/' },
  expect: { status: 200 },
};
const response: Outcome = {
  status: 400,
  issues: [],
  validated: undefined,
  route: undefined,
  headers: {},
  body: undefined,
};
const passing = {
  core: 'pass',
  express4: 'pass',
  express5: 'pass',
  'eov-express4': 'pass',
  'eov-express5': 'pass',
} as const;
const mismatch = 'mismatch:status=400';

it('accepts only the recorded difference', async () => {
  await expect(checkCase(async () => response, example, mismatch)).resolves.toBeUndefined();
});

it('rejects a different mismatch even when the status stays the same', async () => {
  const issues = [{ in: 'query', path: '/limit', code: 'required' }] as const;
  const run = checkCase(async () => ({ ...response, issues }), example, mismatch);

  await expect(run).rejects.toThrow(/parity:update/);
});

it('accepts only a declared startup code', () => {
  const testCase = { ...example, startupError: 'invalid_document' } as const;
  const expected = new DocumentError('invalid_document', example.spec, '');
  const unexpected = new DocumentError('invalid_schema', example.spec, '');

  expect(startupRejection(expected, testCase)).toEqual({ startupError: 'invalid_document' });
  expect(() => startupRejection(unexpected, testCase)).toThrow(DocumentError);
  expect(() => startupRejection(expected, example)).toThrow(DocumentError);
});

it('propagates an exception from a runner with a known mismatch', async () => {
  const failure = new Error('runner failed');
  const run = checkCase(
    async () => {
      throw failure;
    },
    example,
    mismatch,
  );
  await expect(run).rejects.toBe(failure);
});

it('requires a ledger change for an unexpected pass', async () => {
  const file = temporaryLedger({ example: { ...passing, core: mismatch } });
  const state = await runCase(async () => ({ ...response, status: 200 }), example, example.expect);
  const run = checkCase(async () => ({ ...response, status: 200 }), example, mismatch);
  await expect(run).rejects.toThrow(/parity:update/);

  updateLedger(file, [example], { example: { ...passing, core: state } });

  expect(readLedger(file)).toEqual({ example: passing });
});

it.each([
  ['an oracle mismatch', { example: { ...passing, 'eov-express4': mismatch } }, /oracle must pass/],
  ['a missing runner', { example: { core: 'pass' } }, /missing or invalid/],
  ['a missing case', {}, /missing or invalid/],
  ['a regression', { example: { ...passing, core: mismatch } }, /pass → mismatch/],
] satisfies [string, Ledger, RegExp][])(
  'leaves the file untouched after %s',
  (_, results, problem) => {
    const file = temporaryLedger({ example: passing });
    const before = readFileSync(file, 'utf8');

    expect(() => updateLedger(file, [example], results)).toThrow(problem);
    expect(readFileSync(file, 'utf8')).toBe(before);
  },
);

function temporaryLedger(ledger: Ledger): URL {
  const directory = mkdtempSync(join(tmpdir(), 'parity-'));
  onTestFinished(() => rmSync(directory, { recursive: true }));
  const file = pathToFileURL(join(directory, 'ledger.json'));
  writeFileSync(file, JSON.stringify(ledger));
  return file;
}
