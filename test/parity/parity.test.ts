import { describe, expect, it } from 'vitest';

import type { RequestValues } from '../../src/index.ts';
import { cases, dropped } from '../cases/index.ts';
import { type Expectation, type ExpectedIssue, runnerNames } from '../cases/types.ts';
import inventory from './eov-tests.json' with { type: 'json' };
import type { Outcome } from './helpers.ts';
import { readLedger } from './ledger.ts';
import { appliesTo, isEovRunner, runners } from './runners/index.ts';

// `pnpm parity:update` sets this: every case runs as a plain test, and the
// script records which ones pass.
const updating = process.env.PARITY_UPDATE === '1';
const ledger = readLedger();

for (const name of runnerNames) {
  // oxlint-disable-next-line vitest/valid-title -- runner names are string literals
  describe(name, () => {
    for (const testCase of cases.filter((c) => appliesTo(c, name))) {
      const fails = !updating && ledger[testCase.id]?.[name] === 'fail';
      // oxlint-disable-next-line vitest/valid-title -- case ids are strings
      it(testCase.id, { fails }, async () => {
        const want = isEovRunner(name) && testCase.differs ? testCase.differs.eov : testCase.expect;
        const outcome = await runners[name](testCase);
        expect(observed(outcome, want)).toEqual(expected(want));
      });
    }
  });
}

describe('cases', () => {
  it('have unique ids', () => {
    const ids = cases.map((c) => c.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it('run only on Express runners when they set `express`', () => {
    const misplaced = cases.filter((c) => c.express && appliesTo(c, 'core')).map((c) => c.id);
    expect(misplaced).toEqual([]);
  });

  it('come from tests in the EOV inventory', () => {
    const known = new Set([...inventory.tests, ...inventory.skipped]);
    const unknown = [...cases, ...dropped].map((c) => c.from).filter((from) => !known.has(from));
    expect(unknown).toEqual([]);
  });

  it.skipIf(updating)('match the ledger (run `pnpm parity:update` after changing cases)', () => {
    const problems: string[] = [];
    for (const c of cases) {
      for (const name of runnerNames) {
        const state = ledger[c.id]?.[name];
        if (state === undefined) problems.push(`${c.id}: no ${name} entry`);
        else if ((state === 'n/a') === appliesTo(c, name))
          problems.push(`${c.id}: ${name} is ${state}`);
        else if (state === 'fail' && isEovRunner(name)) {
          problems.push(`${c.id}: fails on ${name}; fix the case, or record why we differ`);
        }
      }
    }
    const ids = new Set(cases.map((c) => c.id));
    const stale = Object.keys(ledger).filter((id) => !ids.has(id));
    problems.push(...stale.map((id) => `${id}: no such case`));
    expect(problems).toEqual([]);
  });
});

const parts = ['path', 'query', 'headers', 'cookies', 'body'] as const;

// Picks from the outcome only what the expectation checks, so that one
// `toEqual` compares everything and a failure shows a single diff.
function observed(outcome: Outcome, want: Expectation): object {
  return {
    status: outcome.status,
    issues: sortIssues(outcome.issues),
    ...(want.validated && { validated: pickValidated(outcome.validated, want.validated) }),
    ...(want.route !== undefined && { route: outcome.route }),
    ...(want.headers && { headers: pick(outcome.headers, Object.keys(want.headers)) }),
    ...('body' in want && { body: outcome.body }),
  };
}

function expected(want: Expectation): object {
  return {
    status: want.status,
    issues: sortIssues(want.issues ?? []),
    ...(want.validated && { validated: want.validated }),
    ...(want.route !== undefined && { route: want.route }),
    ...(want.headers && { headers: want.headers }),
    ...('body' in want && { body: want.body }),
  };
}

function pickValidated(
  actual: RequestValues | undefined,
  want: Partial<RequestValues>,
): object | undefined {
  if (!actual) return undefined;
  return Object.fromEntries(
    parts
      .filter((part) => part in want)
      .map((part) => [
        part,
        part === 'headers' ? pick(actual.headers, Object.keys(want.headers ?? {})) : actual[part],
      ]),
  );
}

function pick(record: Readonly<Record<string, unknown>>, keys: readonly string[]): object {
  return Object.fromEntries(keys.map((key) => [key, record[key]]));
}

function issueKey(issue: ExpectedIssue): string {
  return `${issue.in} ${issue.path} ${issue.code}`;
}

function sortIssues(issues: readonly ExpectedIssue[]): ExpectedIssue[] {
  return issues
    .map(({ in: location, path, code }) => ({ in: location, path, code }))
    .toSorted((a, b) => issueKey(a).localeCompare(issueKey(b)));
}
