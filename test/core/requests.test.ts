import { expect, it } from 'vitest';

import { createValidator, type RequestOptions } from '../../src/index.ts';

const integer = { type: 'integer' };
const input = {
  method: 'POST',
  path: '/items/x',
  query: 'limit=x',
  headers: { 'content-type': 'application/json', 'x-count': 'x' },
  cookies: { visits: 'x' },
  body: 'x',
};

async function compile(validateRequests: RequestOptions, extensions: object = {}) {
  return createValidator(
    {
      openapi: '3.1.0',
      info: { title: 'Requests', version: '1' },
      paths: {
        '/items/{id}': {
          post: {
            parameters: [
              // Declared in a different order than they are checked.
              { name: 'visits', in: 'cookie', schema: integer },
              { name: 'X-Count', in: 'header', schema: integer },
              { name: 'limit', in: 'query', schema: integer },
              { name: 'id', in: 'path', required: true, schema: integer },
            ],
            requestBody: { required: true, content: { 'application/json': { schema: integer } } },
            responses: { 200: { description: 'OK' } },
            ...extensions,
          },
        },
      },
    },
    { validateRequests },
  );
}

it('checks path, query, headers, cookies and body in that order', async () => {
  const validator = await compile({ collectAllIssues: true });
  const result = await validator.validateRequest(input);

  expect(result).toMatchObject({
    kind: 'invalid',
    error: {
      status: 400,
      issues: [
        { in: 'path', path: '/id', code: 'type' },
        { in: 'query', path: '/limit', code: 'type' },
        { in: 'header', path: '/x-count', code: 'type' },
        { in: 'cookie', path: '/visits', code: 'type' },
        { in: 'body', path: '', code: 'type' },
      ],
    },
  });
});

it('stops at the first invalid location without collectAllIssues', async () => {
  const validator = await compile({});
  const valid = {
    path: '/items/1',
    query: 'limit=1',
    headers: { ...input.headers, 'x-count': '1' },
    cookies: { visits: '1' },
  };

  const locations: (string | undefined)[] = [];
  const request = { ...input };
  for (const [field, value] of Object.entries(valid)) {
    /* oxlint-disable-next-line no-await-in-loop -- each step fixes the previous failure */
    const result = await validator.validateRequest(request);
    expect.assert(result.kind === 'invalid');
    expect(result.error.issues).toHaveLength(1);
    locations.push(result.error.issues[0]?.in);
    Object.assign(request, { [field]: value });
  }
  const last = await validator.validateRequest(request);

  expect(locations).toEqual(['path', 'query', 'header', 'cookie']);
  expect(last).toMatchObject({ error: { issues: [{ in: 'body', path: '', code: 'type' }] } });
});

it.each([
  { setting: false, override: undefined, allowed: false },
  { setting: true, override: undefined, allowed: true },
  { setting: false, override: true, allowed: true },
  { setting: true, override: false, allowed: false },
])(
  'resolves unknown query parameters from $setting and an override of $override',
  async ({ setting, override, allowed }) => {
    const extensions =
      override === undefined ? {} : { 'x-eov-allow-unknown-query-parameters': override };
    const validator = await compile({ allowUnknownQueryParameters: setting }, extensions);
    const result = await validator.validateRequest({
      ...input,
      path: '/items/1',
      query: 'extra=1',
      headers: { 'content-type': 'application/json' },
      cookies: {},
      body: 1,
    });

    expect(result).toMatchObject(
      allowed
        ? { kind: 'valid', values: { query: { extra: '1' } } }
        : { error: { issues: [{ in: 'query', path: '/extra', code: 'unknown_parameter' }] } },
    );
  },
);
