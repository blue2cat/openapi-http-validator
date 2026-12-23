import { readFileSync, writeFileSync } from 'node:fs';

import { type Case, type RunnerName, runnerNames } from '../cases/types.ts';
import { appliesTo, isEovRunner } from './eligibility.ts';
import { isRecord } from './helpers.ts';

export type LedgerState =
  | 'pass'
  | 'n/a'
  | `unsupported:${string}`
  | `startup:${string}`
  | `mismatch:${string}`;
export type Ledger = Record<string, Partial<Record<RunnerName, LedgerState>>>;

export const ledgerFile = new URL('./ledger.json', import.meta.url);

export function readLedger(file = ledgerFile): Ledger {
  const source = readFileSync(file, 'utf8');
  const ledger: unknown = JSON.parse(source);
  if (!isLedger(ledger)) {
    throw new Error('Malformed parity ledger');
  }
  return ledger;
}

function isLedger(value: unknown): value is Ledger {
  return isRecord(value) && Object.values(value).every(isEntry);
}

function isEntry(value: unknown): value is Ledger[string] {
  if (!isRecord(value)) {
    return false;
  }
  return Object.entries(value).every(([name, state]) => isRunnerName(name) && isLedgerState(state));
}

export function isLedgerState(value: unknown): value is LedgerState {
  return typeof value === 'string' && /^(pass|n\/a|(mismatch|unsupported|startup):.+)$/.test(value);
}

export function isRunnerName(name: string): name is RunnerName {
  return runnerNames.some((runner) => runner === name);
}

export function skippedState(testCase: Case, name: RunnerName): LedgerState | undefined {
  if (!appliesTo(testCase, name)) {
    return 'n/a';
  }
  if (isEovRunner(name)) {
    return undefined;
  }
  if (testCase.unsupported) {
    return `unsupported:${testCase.unsupported}`;
  }
  if (testCase.options?.serDes) {
    return 'unsupported:serDes';
  }
  if (testCase.express?.operationHandlers) {
    return 'unsupported:operationHandlers';
  }
  if (testCase.express?.uploadedFile) {
    return 'unsupported:fileFilter';
  }
  return undefined;
}

function resolveState(
  testCase: Case,
  name: RunnerName,
  result: LedgerState | undefined,
): LedgerState | undefined {
  const skipped = skippedState(testCase, name);
  if (skipped) {
    return result === undefined ? skipped : undefined;
  }
  if (result === 'pass' || result?.startsWith('mismatch:')) {
    return result;
  }
  if (testCase.startupError && result === `startup:${testCase.startupError}`) {
    return result;
  }
  return undefined;
}

export function updateLedger(file: URL, cases: readonly Case[], results: Ledger): void {
  const before = readLedger(file);
  const after: Ledger = {};
  const problems: string[] = [];
  const ids = cases.map((testCase) => testCase.id);
  if (!ids.length || new Set(ids).size !== ids.length) {
    throw new Error('Expected a nonempty suite with unique case ids');
  }
  const sorted = cases.toSorted((a, b) => (a.id < b.id ? -1 : 1));
  for (const testCase of sorted) {
    const { id } = testCase;
    const entry: Ledger[string] = {};
    for (const name of runnerNames) {
      const state = resolveState(testCase, name, results[id]?.[name]);
      if (!state) {
        problems.push(`${id} on ${name}: missing or invalid result`);
        continue;
      }
      if (isEovRunner(name) && state !== 'pass') {
        problems.push(`${id} on ${name}: oracle must pass`);
      }
      if (before[id]?.[name] === 'pass' && state !== 'pass') {
        problems.push(`${id} on ${name}: pass → ${state}`);
      }
      entry[name] = state;
    }
    after[id] = entry;
  }
  if (problems.length) {
    throw new Error(problems.join('\n'));
  }
  writeFileSync(file, `${JSON.stringify(after, null, 2)}\n`);
}
