import { expect, it } from 'vitest';

import {
  createValidator,
  type RequestResult,
  type ResponseResult,
  type ValidatorOptions,
} from '../../src/index.ts';

type Direction = 'request' | 'response';

const directions: readonly Direction[] = ['request', 'response'];

/** Compiles one schema as both a request body and a response body. */
async function compile(schema: object, options: ValidatorOptions = {}) {
  const content = { 'application/json': { schema } };
  const validator = await createValidator(
    {
      openapi: '3.1.0',
      info: { title: 'Policies', version: '1' },
      paths: {
        '/': {
          post: {
            requestBody: { required: true, content },
            responses: { 200: { description: 'OK', content } },
          },
        },
      },
    },
    { validateResponses: true, ...options },
  );

  return async function check(direction: Direction, body: unknown) {
    if (direction === 'request') {
      const headers = { 'content-type': 'application/json' };
      const result = await validator.validateRequest({ method: 'POST', path: '/', headers, body });
      return result.kind === 'valid' ? result.values.body : readCodes(result);
    }

    const match = validator.match('POST', '/');
    expect.assert(match.kind === 'matched');
    const result = validator.validateResponse(match.operation, { status: 200, body });
    return result.kind === 'valid' ? result.body : readCodes(result);
  };
}

function readCodes(result: RequestResult | ResponseResult): string[] {
  expect.assert(result.kind === 'invalid');
  return result.error.issues.map(({ path, code }) => `${path} ${code}`);
}

const formatCases = directions.flatMap((direction) => [
  { direction, validateFormats: false, invalidDate: 'valid', custom: 'valid' } as const,
  { direction, validateFormats: 'fast', invalidDate: 'valid', custom: 'invalid' } as const,
  { direction, validateFormats: 'full', invalidDate: 'invalid', custom: 'invalid' } as const,
]);

it.each(formatCases)(
  'applies validateFormats $validateFormats to a $direction',
  async ({ direction, validateFormats, invalidDate, custom }) => {
    const properties = { date: { format: 'date' }, code: { format: 'code' } };
    const check = await compile({ properties }, { validateFormats, customFormats: { code: /^c/ } });
    const date = { date: '2026-02-31' };
    const code = { code: 'x' };

    const dateResult = await check(direction, date);
    const codeResult = await check(direction, code);

    expect(dateResult).toEqual(invalidDate === 'valid' ? date : ['/date format']);
    expect(codeResult).toEqual(custom === 'valid' ? code : ['/code format']);
  },
);

it.each(['anyOf', 'allOf'])('fills %s defaults in requests only', async (keyword) => {
  const branch = { type: 'object', properties: { size: { type: 'integer', default: 1 } } };
  const check = await compile({ [keyword]: [branch] });

  expect(await check('request', {})).toEqual({ size: 1 });
  expect(await check('response', {})).toEqual({});
});

it('forbids the annotation that belongs to the other direction', async () => {
  const properties = { id: { readOnly: true }, secret: { writeOnly: true } };
  const check = await compile({ type: 'object', properties });

  expect(await check('request', { id: 1 })).toEqual(['/id readOnly']);
  expect(await check('request', { secret: 1 })).toEqual({ secret: 1 });
  expect(await check('response', { secret: 1 })).toEqual(['/secret writeOnly']);
  expect(await check('response', { id: 1 })).toEqual({ id: 1 });
});

it.each([
  {
    enabled: 'request',
    options: { validateRequests: { coerceBody: true, removeAdditionalProperties: true } },
  },
  {
    enabled: 'response',
    options: { validateResponses: { coerceBody: true, removeAdditionalProperties: true } },
  },
] as const)('transforms only the $enabled when only it is set', async ({ enabled, options }) => {
  const properties = { count: { type: 'integer' } };
  const check = await compile({ type: 'object', properties, additionalProperties: false }, options);

  for (const direction of directions) {
    const isEnabled = direction === enabled;
    /* oxlint-disable-next-line no-await-in-loop -- one check at a time keeps failures readable */
    const coerced = await check(direction, { count: '1' });
    /* oxlint-disable-next-line no-await-in-loop -- one check at a time keeps failures readable */
    const removed = await check(direction, { count: 1, extra: true });

    expect(coerced).toEqual(isEnabled ? { count: 1 } : ['/count type']);
    expect(removed).toEqual(isEnabled ? { count: 1 } : ['/extra additionalProperties']);
  }
});

it.each([
  {
    requestErrors: 2,
    responseErrors: 1,
    options: { validateRequests: { collectAllIssues: true } },
  },
  {
    requestErrors: 1,
    responseErrors: 2,
    options: { validateResponses: { collectAllIssues: true } },
  },
])(
  'reads collectAllIssues from its own direction',
  async ({ requestErrors, responseErrors, options }) => {
    const check = await compile({ type: 'object', required: ['a', 'b'] }, options);

    expect(await check('request', {})).toHaveLength(requestErrors);
    expect(await check('response', {})).toHaveLength(responseErrors);
  },
);

it('converts plain parameters without converting JSON parameters or bodies', async () => {
  const schema = { type: 'integer' };
  const validator = await createValidator({
    openapi: '3.1.0',
    info: { title: 'Coercion', version: '1' },
    paths: {
      '/': {
        post: {
          parameters: [
            { name: 'plain', in: 'query', schema },
            { name: 'json', in: 'query', content: { 'application/json': { schema } } },
          ],
          requestBody: { content: { 'application/json': { schema } } },
          responses: { 200: { description: 'OK' } },
        },
      },
    },
  });
  const request = { method: 'POST', path: '/', headers: { 'content-type': 'application/json' } };

  expect(await validator.validateRequest({ ...request, query: 'plain=1&json=2' })).toMatchObject({
    values: { query: { plain: 1, json: 2 } },
  });
  expect(await validator.validateRequest({ ...request, query: 'json=%222%22' })).toMatchObject({
    error: { issues: [{ in: 'query', path: '/json', code: 'type' }] },
  });
  expect(await validator.validateRequest({ ...request, body: '1' })).toMatchObject({
    error: { issues: [{ in: 'body', path: '', code: 'type' }] },
  });
});
