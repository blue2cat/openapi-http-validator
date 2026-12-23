import { startVitest } from 'vitest/node';

import { cases } from '../cases/index.ts';
import { prop } from './helpers.ts';
import { isLedgerState, isRunnerName, type Ledger, ledgerFile, updateLedger } from './ledger.ts';

process.env.PARITY_UPDATE = '1';
const vitest = await startVitest(['test/parity/parity.test.ts'], { run: true, watch: false });
const results: Ledger = {};
try {
  for (const module of vitest.state.getTestModules()) {
    if (module.state() !== 'passed') {
      throw new Error('Parity suite failed. Leaving the ledger unchanged.');
    }
    for (const test of module.children.allTests()) {
      const suite = test.parent.type === 'suite' ? test.parent.name : '';
      if (!isRunnerName(suite)) {
        continue;
      }
      const state = prop(test.meta(), 'parity');
      const entry = (results[test.name] ??= {});
      if (test.result().state !== 'passed' || !isLedgerState(state) || entry[suite]) {
        throw new Error(`Invalid parity result for ${test.fullName}`);
      }
      entry[suite] = state;
    }
  }
} finally {
  await vitest.close();
}
if (process.exitCode || vitest.state.getUnhandledErrors().length) {
  throw new Error('Parity run failed. Leaving the ledger unchanged.');
}
updateLedger(ledgerFile, cases, results);
