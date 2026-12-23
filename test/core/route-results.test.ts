import { expect, it } from 'vitest';

import { createValidator, type ValidatorOptions } from '../../src/index.ts';

const operation = { responses: { 200: { description: 'OK' } } };
const parameters = ['a', 'b'].map((name) => ({
  name,
  in: 'path',
  required: true,
  schema: { type: 'string' },
}));

async function compile(options: ValidatorOptions = {}) {
  return createValidator(
    {
      openapi: '3.1.0',
      info: { title: 'Routes', version: '1' },
      servers: [{ url: '/v1' }],
      paths: {
        '/pets': { get: operation, post: operation },
        '/split/{a}2{b}': { get: { ...operation, parameters } },
      },
    },
    options,
  );
}

const malformed = {
  match: { kind: 'malformed_path', error: { status: 400, issues: [{ code: 'malformed_uri' }] } },
  request: {
    kind: 'invalid',
    operation: undefined,
    error: { status: 400, issues: [{ in: 'path', path: '', code: 'malformed_uri' }] },
  },
};

function skipped(reason: string) {
  return { match: { kind: 'skipped', reason }, request: { kind: 'skipped', reason } };
}

const missing = {
  match: { kind: 'not_found' },
  request: {
    kind: 'invalid',
    operation: undefined,
    error: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
  },
};

const wrongMethod = {
  match: { kind: 'method_not_allowed', allow: ['GET', 'POST'] },
  request: {
    kind: 'invalid',
    operation: undefined,
    error: {
      status: 405,
      headers: { Allow: 'GET, POST' },
      issues: [{ in: 'method', path: '', code: 'method_not_allowed' }],
    },
  },
};

const found = { match: { kind: 'matched', basePath: '/v1' }, request: { kind: 'valid' } };

it.each([
  { title: 'a documented path', path: '/v1/pets', expected: found },
  { title: 'a trailing slash', path: '/v1/pets/', expected: found },
  {
    title: 'a strict trailing slash',
    path: '/v1/pets/',
    options: { strictTrailingSlash: true },
    expected: missing,
  },
  { title: 'different case', path: '/v1/PETS', expected: missing },
  {
    title: 'different case without case sensitivity',
    path: '/v1/PETS',
    options: { caseSensitivePaths: false },
    expected: found,
  },
  { title: 'an unknown path', path: '/v1/cats', expected: missing },
  { title: 'an undocumented method', method: 'DELETE', path: '/v1/pets', expected: wrongMethod },
  { title: 'a relative path', path: 'v1/pets', expected: malformed },
  { title: 'a malformed escape', path: '/v1/%zz', expected: malformed },
  { title: 'an escape split by a template literal', path: '/v1/split/%20x', expected: malformed },
  { title: 'an unmanaged path', path: '/other', expected: skipped('unmanaged') },
  {
    title: 'an ignored path',
    path: '/v1/pets',
    options: { ignorePaths: /pets/ },
    expected: skipped('ignored'),
  },
  {
    title: 'an undocumented method that is allowed through',
    method: 'DELETE',
    path: '/v1/pets',
    options: { ignoreUndocumented: true },
    expected: skipped('undocumented'),
  },
])(
  'gives match and validateRequest the same answer for $title',
  async ({ method = 'GET', path, options, expected }) => {
    const validator = await compile(options);

    expect(validator.match(method, path)).toMatchObject(expected.match);
    expect(await validator.validateRequest({ method, path })).toMatchObject(expected.request);
  },
);
