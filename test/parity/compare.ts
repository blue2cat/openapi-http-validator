import { strictEqual } from 'node:assert/strict';
import { inspect, isDeepStrictEqual, MIMEType } from 'node:util';

import type { RequestValues } from '../../src/index.ts';
import type { Case, Expectation, ExpectedIssue } from '../cases/types.ts';
import type { Outcome, Runner } from './helpers.ts';
import type { LedgerState } from './ledger.ts';

export async function checkCase(
  runner: Runner,
  testCase: Case,
  baseline: LedgerState | undefined,
): Promise<void> {
  const result = await runCase(runner, testCase, testCase.expect);
  strictEqual(
    result,
    baseline,
    `Expected ${baseline}, got ${result}. Review before running pnpm parity:update`,
  );
}

export async function runCase(
  runner: Runner,
  testCase: Case,
  want: Expectation,
): Promise<LedgerState> {
  const outcome = await runner(testCase);
  if ('startupError' in outcome) {
    return `startup:${outcome.startupError}`;
  }
  const actual = observed(outcome, want);
  const target = expected(want);
  const differences: string[] = [];
  for (const key of Object.keys(target)) {
    if (!isDeepStrictEqual(actual[key], target[key])) {
      const value =
        key === 'issues'
          ? formatIssues(outcome.issues)
          : inspect(actual[key], {
              sorted: true,
              breakLength: Infinity,
              compact: true,
              depth: null,
            });
      differences.push(`${key}=${value}`);
    }
  }
  if (!differences.length) {
    return 'pass';
  }
  return `mismatch:${differences.join(';')}`;
}

const parts = ['path', 'query', 'headers', 'cookies', 'body'] as const;

function observed(outcome: Outcome, want: Expectation): Record<string, unknown> {
  return {
    status: outcome.status,
    issues: sortIssues(outcome.issues),
    ...(want.validated && { validated: pickValidated(outcome.validated, want.validated) }),
    ...(want.route !== undefined && { route: outcome.route }),
    ...(want.headers && { headers: responseHeaders(outcome.headers, want.headers) }),
    ...('body' in want && { body: outcome.body }),
  };
}

function expected(want: Expectation): Record<string, unknown> {
  return {
    status: want.status,
    issues: sortIssues(want.issues ?? []),
    ...(want.validated && { validated: want.validated }),
    ...(want.route !== undefined && { route: want.route }),
    ...(want.headers && { headers: responseHeaders(want.headers, want.headers) }),
    ...('body' in want && { body: want.body }),
  };
}

export function pickValidated(
  actual: RequestValues | undefined,
  want: Partial<RequestValues>,
): object | undefined {
  if (!actual) {
    return undefined;
  }
  const selected: Record<string, unknown> = {};
  for (const part of parts) {
    if (part in want) {
      selected[part] =
        part === 'headers' ? pick(actual.headers, Object.keys(want.headers ?? {})) : actual[part];
    }
  }
  return selected;
}

function pick(
  record: Readonly<Record<string, unknown>>,
  keys: readonly string[],
): Record<string, unknown> {
  return Object.fromEntries(keys.map((key) => [key, record[key]]));
}

function formatIssues(issues: readonly ExpectedIssue[]): string {
  const keys = issues.map(issueKey);
  keys.sort();
  return `[${keys.join(',')}]`;
}

function issueKey(issue: ExpectedIssue): string {
  return `${issue.in}:${issue.path}:${issue.code}`;
}

function sortIssues(issues: readonly ExpectedIssue[]): ExpectedIssue[] {
  const selected = issues.map(({ in: location, path, code }) => ({ in: location, path, code }));
  return selected.toSorted((a, b) => issueKey(a).localeCompare(issueKey(b)));
}

// Express 4 and 5 put the implicit UTF-8 charset in different positions.
function responseHeaders(
  actual: Readonly<Record<string, string>>,
  want: Readonly<Record<string, string>>,
): Record<string, unknown> {
  const headers = pick(actual, Object.keys(want));
  const type = actual['content-type'];
  if (!type || !want['content-type']) {
    return headers;
  }
  const media = new MIMEType(type);
  return {
    ...headers,
    'content-type': {
      type: media.essence,
      parameters: { charset: 'utf-8', ...Object.fromEntries(media.params) },
    },
  };
}
