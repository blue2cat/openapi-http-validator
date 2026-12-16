// `pnpm parity:update`: runs the parity suite and rewrites the ledger from the results.
import { startVitest } from 'vitest/node';

import { runnerNames } from '../cases/types.ts';
import { countPassing, isRunnerName, type Ledger, readLedger, writeLedger } from './ledger.ts';

process.env.PARITY_UPDATE = '1';
const vitest = await startVitest(['test/parity/parity.test.ts'], { run: true, watch: false });

const before = readLedger();
const after: Ledger = {};
const problems: string[] = [];
for (const module of vitest.state.getTestModules()) {
  problems.push(...module.errors().map((e) => e.message));
  for (const test of module.children.allTests()) {
    const passed = test.result().state === 'passed';
    const suite = test.parent.type === 'suite' ? test.parent.name : '';
    if (isRunnerName(suite)) (after[test.name] ??= {})[suite] = passed ? 'pass' : 'fail';
    else if (!passed && test.result().state !== 'skipped') problems.push(test.fullName);
  }
}
await vitest.close();

if (problems.length > 0 || Object.keys(after).length === 0) {
  console.error(`Not updating the ledger. Fix these first:\n${problems.join('\n')}`);
  process.exitCode = 1;
} else {
  writeLedger(after);
  for (const name of runnerNames) {
    console.log(`${name}: ${countPassing(before, name)} → ${countPassing(after, name)} pass`);
  }
  // The run itself fails whenever a case does; that's expected here.
  process.exitCode = 0;
}
