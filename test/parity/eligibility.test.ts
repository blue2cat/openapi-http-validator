import { expect, it } from 'vitest';

import type { Case } from '../cases/types.ts';
import { appliesTo } from './eligibility.ts';

const example: Case = {
  id: 'example',
  from: 'example',
  spec: 'renamed.yaml',
  request: { method: 'GET', url: '/' },
  expect: { status: 200 },
};

it.each(['componentMapInheritance', 'slashlessPointers'] as const)(
  'selects runners by the declared %s requirement',
  (requires) => {
    const extended = { ...example, requires };

    expect(appliesTo(example, 'core')).toBe(true);
    expect(appliesTo(extended, 'core')).toBe(false);
    expect(appliesTo(extended, 'express5')).toBe(true);
    expect(appliesTo(extended, 'eov-express4')).toBe(true);
  },
);
