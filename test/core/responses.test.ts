import { expect, it } from 'vitest';

import { createValidator, type HttpResponse, type ResponseOptions } from '../../src/index.ts';

const json = { 'application/json': { schema: { type: 'integer' } } };
const text = { 'text/plain': { schema: { type: 'string', minLength: 2 } } };

async function compile(responses: object, options: ResponseOptions = {}, method = 'get') {
  const validator = await createValidator(
    {
      openapi: '3.1.0',
      info: { title: 'Responses', version: '1' },
      paths: { '/': { [method]: { responses } } },
    },
    { validateResponses: options, validateRequests: false },
  );
  const match = validator.match(method, '/');
  if (match.kind !== 'matched') {
    throw new Error('Expected a matched operation');
  }
  return (response: HttpResponse, accept = '*/*') =>
    validator.validateResponse(match.operation, response, { headers: { accept } });
}

function failure(code: string) {
  return {
    kind: 'invalid',
    error: { status: 500, issues: [{ in: 'response', path: '', code }] },
  };
}

it('selects exact status before range before default, including application errors', async () => {
  const validate = await compile({
    500: { description: 'Failure', content: json },
    '5XX': { description: 'Other errors', content: text },
    default: { description: 'Empty' },
  });

  expect(validate({ status: 500, body: 0 })).toMatchObject({ kind: 'valid' });
  expect(validate({ status: 500, body: 'wrong' })).toMatchObject(failure('type'));
  expect(validate({ status: 502, body: 'bad gateway' })).toMatchObject({ kind: 'valid' });
  expect(validate({ status: 502 })).toMatchObject(failure('required'));
  expect(validate({ status: 404 })).toMatchObject({ kind: 'valid' });
  expect(validate({ status: 404, body: false })).toMatchObject(failure('unexpected_body'));
});

it('rejects invalid status codes before matching a range or default', async () => {
  const validate = await compile({
    '2XX': { description: 'Success' },
    default: { description: 'Other' },
  });

  for (const status of [20, 99, 200.5, 600, 2000, NaN]) {
    expect(validate({ status })).toMatchObject(failure('no_response_schema'));
  }
});

it('requires a declared status even without a body', async () => {
  const validate = await compile({ 200: { description: 'OK' } });

  expect(validate({ status: 204 })).toMatchObject(failure('no_response_schema'));
  expect(validate({ status: 500 })).toMatchObject(failure('no_response_schema'));
});

it.each([
  ['head', 200],
  ['get', 103],
  ['get', 204],
  ['get', 304],
  ['get', 205],
] as const)('checks headers but forbids content for %s %i', async (method, status) => {
  const headers = { 'X-Id': { required: true, schema: { type: 'integer' } } };
  const validate = await compile(
    { default: { description: 'OK', headers, content: json } },
    {},
    method,
  );
  const response = { status, headers: { 'X-ID': '1' } };

  expect(validate(response)).toEqual({ kind: 'valid', headers: { 'x-id': '1' }, body: undefined });
  expect(validate({ ...response, body: null })).toMatchObject(failure('unexpected_body'));
  expect(validate({ status })).toMatchObject({
    error: { issues: [{ in: 'header', path: '/x-id', code: 'required' }] },
  });
});

it('uses the actual media type even when Accept disagrees and rejects ambiguous or invalid types', async () => {
  const content = { ...json, ...text };
  const validate = await compile({ 200: { description: 'OK', content } });
  const response = { status: 200, body: 'ok' };
  const headers = { 'Content-Type': 'Text/Plain; charset=UTF-8' };

  expect(validate({ ...response, headers }, 'application/json')).toMatchObject({
    kind: 'valid',
    headers: { 'content-type': 'Text/Plain; charset=UTF-8' },
  });
  expect(validate(response, 'text/plain')).toMatchObject(failure('no_response_schema'));
  for (const type of ['text/html', 'text/plain; charset', '', ['text/plain', 'text/plain']]) {
    expect(validate({ ...response, headers: { 'content-type': type } })).toMatchObject(
      failure('no_response_schema'),
    );
  }
});

it('prefers specific media declarations and never invents a concrete type for a wildcard', async () => {
  const content = {
    '*/*': {},
    'text/*': { schema: { type: 'boolean' } },
    ...text,
    'text/plain; profile=v2': { schema: { const: 'v2' } },
  };
  const validate = await compile({
    200: { description: 'OK', content },
    201: { description: 'Created', content: { '*/*': {} } },
  });
  const check = (type: string) =>
    validate({ status: 200, headers: { 'content-type': type }, body: 'ok' });

  expect(check('text/plain; profile="v2"')).toMatchObject(failure('const'));
  expect(check('text/plain')).toMatchObject({ kind: 'valid' });
  expect(check('text/html')).toMatchObject(failure('type'));
  expect(check('application/json')).toMatchObject({ kind: 'valid' });
  expect(validate({ status: 201, body: 1 })).toMatchObject(failure('no_response_schema'));
});

it('distinguishes omitted content from null even without a schema', async () => {
  const content = { 'application/json': {} };
  const validate = await compile({ 200: { description: 'OK', content } });

  expect(validate({ status: 200 })).toMatchObject(failure('required'));
  expect(validate({ status: 200, body: null })).toEqual({
    kind: 'valid',
    headers: { 'content-type': 'application/json' },
    body: null,
  });
});

it('validates serialized headers independently of body coercion and returns their original values', async () => {
  const headers = {
    'X-Ids': { schema: { type: 'array', items: { type: 'integer' } } },
    'X-Info': { content: json },
  };
  const validate = await compile(
    { 200: { description: 'OK', headers, content: json } },
    { collectAllIssues: true },
  );
  const values = Object.freeze({ 'X-IDS': Object.freeze(['1,2', '3']), 'X-Info': '4' });

  expect(validate({ status: 200, headers: values, body: 1 })).toMatchObject({
    kind: 'valid',
    headers: { 'x-ids': ['1,2', '3'], 'x-info': '4' },
  });
  expect(
    validate({ status: 200, headers: { 'X-Ids': '1,bad', 'x-info': '{' }, body: '1' }),
  ).toMatchObject({
    error: {
      status: 500,
      issues: [
        { in: 'header', path: '/x-ids/1', code: 'type' },
        { in: 'header', path: '/x-info', code: 'malformed_json' },
        { in: 'response', path: '', code: 'type' },
      ],
    },
  });
});

it('rejects ambiguous duplicate declarations at startup even for unused statuses', async () => {
  const content = { ...json, 'Application/JSON; charset=utf-8': {} };

  await expect(
    compile({ 200: { description: 'OK' }, 503: { description: 'Busy', content } }),
  ).rejects.toThrow(TypeError);
});

it('accepts one Content-Type line and rejects repeated lines across name casing', async () => {
  const validate = await compile({ 200: { description: 'OK', content: json } });
  const headers = { 'Content-Type': ['application/json'] };
  const repeated = { ...headers, 'content-type': 'application/json' };

  const single = validate({ status: 200, headers, body: 1 });
  const duplicate = validate({ status: 200, headers: repeated, body: 1 });

  expect(single).toMatchObject({
    kind: 'valid',
    headers: { 'content-type': ['application/json'] },
  });
  expect(duplicate).toMatchObject(failure('no_response_schema'));
});

it.each(['application/json; charset', 'text/plain; charset=utf-8; Charset=utf-8'])(
  'rejects malformed response header content %s at startup',
  async (type) => {
    const headers = { 'X-Info': { content: { [type]: {} } } };

    await expect(compile({ 200: { description: 'OK', headers } })).rejects.toThrow(TypeError);
  },
);

it('converts a numeric header constant only when its schema declares a numeric type', async () => {
  const headers = {
    'X-Typed': { schema: { type: 'integer', const: 0 } },
    'X-Untyped': { schema: { const: 0 } },
  };
  const validate = await compile({ 200: { description: 'OK', headers } });

  expect(validate({ status: 200, headers: { 'X-Typed': '0' } })).toMatchObject({ kind: 'valid' });
  expect(validate({ status: 200, headers: { 'X-Untyped': '0' } })).toMatchObject({
    kind: 'invalid',
    error: {
      issues: [{ in: 'header', path: '/x-untyped', code: 'const', params: { allowedValue: 0 } }],
    },
  });
});
