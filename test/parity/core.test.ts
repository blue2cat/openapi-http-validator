import { expect, it } from 'vitest';

import { responsesCases } from '../cases/responses-cases.ts';
import { runCore } from './runners/core.ts';

it('checks responses for matched operations when request validation is disabled', async () => {
  const example = responsesCases.find((entry) => entry.id === 'responses.documented-text');
  if (!example) {
    throw new Error('Missing documented text response case');
  }

  const result = await runCore({
    ...example,
    options: { validateRequests: false, validateResponses: true },
  });

  expect(result).toMatchObject({
    status: 500,
    route: '/users',
    issues: [{ in: 'response', path: '', code: 'unexpected_body' }],
  });
});
