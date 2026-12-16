import { readFileSync, writeFileSync } from 'node:fs';

import { type RunnerName, runnerNames } from '../cases/types.ts';
import { isRecord } from './helpers.ts';

const states = ['pass', 'fail', 'n/a'] as const;
export type LedgerState = (typeof states)[number];
/** Case id → runner → state. */
export type Ledger = Record<string, Partial<Record<RunnerName, LedgerState>>>;

const file = new URL('./ledger.json', import.meta.url);

export function readLedger(): Ledger {
  const ledger: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isLedger(ledger)) throw new Error('ledger.json is malformed. Run `pnpm parity:update`');
  return ledger;
}

/** Writes cases in id order and runners in `runnerNames` order, so diffs stay small. */
export function writeLedger(ledger: Ledger): void {
  const sorted = Object.fromEntries(
    Object.keys(ledger)
      .toSorted()
      .map((id) => [
        id,
        Object.fromEntries(runnerNames.map((name) => [name, ledger[id]?.[name] ?? 'n/a'])),
      ]),
  );
  writeFileSync(file, `${JSON.stringify(sorted, null, 2)}\n`);
}

export function countPassing(ledger: Ledger, name: RunnerName): number {
  return Object.values(ledger).filter((entry) => entry[name] === 'pass').length;
}

export function isRunnerName(name: string): name is RunnerName {
  return runnerNames.some((n) => n === name);
}

function isLedger(value: unknown): value is Ledger {
  return (
    isRecord(value) &&
    Object.values(value).every(
      (entry) =>
        isRecord(entry) &&
        Object.entries(entry).every(
          ([name, state]) => isRunnerName(name) && states.some((s) => s === state),
        ),
    )
  );
}
