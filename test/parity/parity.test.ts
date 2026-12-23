import { describe, expect, it } from 'vitest';

import { internalCases } from '../cases/eov-internals.ts';
import { cases, dropped } from '../cases/index.ts';
import { expressRunners, runnerNames } from '../cases/types.ts';
import { checkCase, runCase } from './compare.ts';
import { appliesTo, isEovRunner } from './eligibility.ts';
import inventory from './eov-tests.json' with { type: 'json' };
import { readLedger, skippedState } from './ledger.ts';
import { runners } from './runners/index.ts';

// The updater reads each completed comparison from Vitest's task metadata.
const updating = process.env.PARITY_UPDATE === '1';
const ledger = readLedger();

for (const name of runnerNames) {
  // oxlint-disable-next-line vitest/valid-title -- runner names are string literals
  describe(name, () => {
    for (const testCase of cases) {
      if (skippedState(testCase, name)) {
        continue;
      }
      // oxlint-disable-next-line vitest/valid-title -- case ids are strings
      it(testCase.id, async ({ task }) => {
        const oracle = isEovRunner(name);
        if (!oracle && !updating) {
          await checkCase(runners[name], testCase, ledger[testCase.id]?.[name]);
          return;
        }
        const want = oracle && testCase.differs ? testCase.differs.eov : testCase.expect;
        const state = await runCase(runners[name], testCase, want);
        Object.assign(task.meta, { parity: state });
        if (!oracle) {
          return;
        }
        expect(state).toBe('pass');
      });
    }
  });
}

describe('cases', () => {
  it('have unique ids', () => {
    const ids = cases.map((c) => c.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it('include every Express runner and exclude the core for Express setups', () => {
    const misplaced: string[] = [];
    for (const testCase of cases) {
      if (!testCase.express) {
        continue;
      }
      const missing = expressRunners.some((name) => !appliesTo(testCase, name));
      if (missing || appliesTo(testCase, 'core')) {
        misplaced.push(testCase.id);
      }
    }
    expect(misplaced).toEqual([]);
  });

  it('come from tests in the EOV inventory', () => {
    const known = new Set([...inventory.tests, ...inventory.skipped]);
    const sources = [...cases, ...internalCases, ...dropped].map((testCase) => testCase.from);
    const unknown = sources.filter((from) => !known.has(from));
    expect(unknown).toEqual([]);
  });

  it.skipIf(updating)('match the ledger (run `pnpm parity:update` after changing cases)', () => {
    const problems: string[] = [];
    for (const c of cases) {
      for (const name of runnerNames) {
        const state = ledger[c.id]?.[name];
        const skipped = skippedState(c, name);
        if (!state || (skipped && state !== skipped)) {
          problems.push(`${c.id}: ${name} is ${state}`);
        }
        if (isEovRunner(name) && state !== 'pass') {
          problems.push(`${c.id}: oracle must pass on ${name}`);
        }
      }
    }
    const ids = new Set(cases.map((c) => c.id));
    const stale = Object.keys(ledger).filter((id) => !ids.has(id));
    problems.push(...stale.map((id) => `${id}: no such case`));
    expect(problems).toEqual([]);
  });
});
