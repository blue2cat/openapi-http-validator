import express5 from 'express';
import express4 from 'express4';

import type { Case, RunnerName } from '../../cases/types.ts';
import type { Runner } from '../helpers.ts';
import { runCore } from './core.ts';
import { eovRunner } from './eov.ts';

export const runners: Readonly<Record<RunnerName, Runner>> = {
  core: runCore,
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Express 4's types differ from 5's only in route matchers, which the runner doesn't use
  'eov-express4': eovRunner(express4 as unknown as typeof express5),
  'eov-express5': eovRunner(express5),
};

export function isEovRunner(name: RunnerName): boolean {
  return name.startsWith('eov-');
}

export function appliesTo(c: Case, name: RunnerName): boolean {
  return c.runners?.includes(name) ?? true;
}
