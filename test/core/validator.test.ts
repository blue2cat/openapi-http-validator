import { describe, expect, it } from 'vitest';

import { createValidator } from '../../src/index.ts';

describe('createValidator (stub)', () => {
  it('returns a promise that rejects, rather than throwing', async () => {
    let result: Promise<unknown> | undefined;
    expect(() => {
      result = createValidator({ openapi: '3.1.0', info: { title: 't', version: '1' } });
    }).not.toThrow();
    await expect(result).rejects.toThrow('not implemented');
  });
});
