import express5 from 'express';
import express4 from 'express4';

import type { Case, RunnerName } from '../../cases/types.ts';
import type { Runner } from '../helpers.ts';
import { runCore } from './core.ts';
import { createEovAdapter } from './eov.ts';
import { expressRunner } from './express-app.ts';
import { createExpressAdapter } from './express.ts';

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Express 4's types differ only in route matchers the runners don't use
const legacyExpress = express4 as unknown as typeof express5;

export const runners: Readonly<Record<RunnerName, Runner>> = {
  core: runCore,
  express4: expressRunner(legacyExpress, createExpressAdapter),
  express5: expressRunner(express5, createExpressAdapter),
  'eov-express4': expressRunner(legacyExpress, createEovAdapter),
  'eov-express5': expressRunner(express5, createEovAdapter),
};

export function isEovRunner(name: RunnerName): boolean {
  return name.startsWith('eov-');
}

export function appliesTo(c: Case, name: RunnerName): boolean {
  // EOV inherits component maps and accepts slashless OpenAPI pointers.
  // Strict loading rejects these documents before any HTTP request can run.
  const requiresMapInheritance = c.spec === 'eov/resources/openapi.yaml';
  const requiresSlashlessPointers = c.spec === 'eov/resources/path.level.parameters.yaml';
  if (name === 'core' && (requiresMapInheritance || requiresSlashlessPointers)) {
    return false;
  }
  return c.runners?.includes(name) ?? true;
}
