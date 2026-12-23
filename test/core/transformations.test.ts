import { expect, it } from 'vitest';

import { createValidator, type ValidatorOptions } from '../../src/index.ts';
import { deepFreeze } from '../parity/helpers.ts';

const request = { method: 'post', path: '/', headers: { 'content-type': 'application/json' } };
const root = { $ref: '#/components/schemas/Root' };

async function compileBody(
  schema: object,
  options: ValidatorOptions = {},
  components: object = {},
) {
  const content = { 'application/json': { schema: root } };
  const post = {
    requestBody: { required: true, content },
    responses: { 200: { description: 'OK', content } },
  };
  const validator = await createValidator(
    {
      openapi: '3.1.0',
      info: { title: 'Bodies', version: '1' },
      paths: { '/': { post } },
      components: { schemas: { Root: schema, ...components } },
    },
    options,
  );
  const match = validator.match('post', '/');
  if (match.kind !== 'matched') {
    throw new Error('Expected a match');
  }
  return {
    request: (body: unknown) => validator.validateRequest({ ...request, body }),
    response: (body: unknown) => validator.validateResponse(match.operation, { status: 200, body }),
  };
}

const transformations = { coerceBody: true, removeAdditionalProperties: true };

it('returns coerced primitive roots without inventing absent bodies', async () => {
  const check = await compileBody(
    { type: 'integer', default: 3 },
    {
      validateRequests: transformations,
      validateResponses: transformations,
    },
  );
  expect(await check.request('2')).toMatchObject({ kind: 'valid', values: { body: 2 } });
  expect(check.response('4')).toMatchObject({ kind: 'valid', body: 4 });
  expect(await check.request(undefined)).toMatchObject({
    error: { issues: [{ in: 'body', path: '', code: 'required' }] },
  });
});

it.each(['oneOf', 'anyOf'])(
  'isolates defaults, coercion and removal across %s alternatives',
  async (keyword) => {
    const first = {
      type: 'object',
      properties: { value: { type: 'integer', minimum: 10 }, wrong: { default: true } },
      additionalProperties: false,
    };
    const second = {
      type: 'object',
      required: ['keep'],
      properties: { keep: { type: 'integer' }, value: { const: '2' }, right: { default: true } },
      additionalProperties: false,
    };
    const check = await compileBody(
      { [keyword]: [first, second] },
      {
        validateRequests: transformations,
        validateResponses: transformations,
      },
    );
    const input = { value: '2', keep: '3', extra: true };
    const result = await check.request(input);
    if (result.kind !== 'valid') {
      throw new Error('Expected a valid request');
    }
    expect(result.values.body).toEqual({ value: '2', keep: 3, right: true });
    expect(check.response(input)).toMatchObject({ kind: 'valid', body: { value: '2', keep: 3 } });
    expect(input).toEqual({ value: '2', keep: '3', extra: true });
  },
);

it('keeps the first successful anyOf transformation on a primitive', async () => {
  const check = await compileBody(
    { anyOf: [{ type: 'integer' }, { type: 'string' }] },
    {
      validateRequests: transformations,
    },
  );
  expect(await check.request('2')).toMatchObject({ kind: 'valid', values: { body: 2 } });
});

it('rejects two matching oneOf branches even when a discriminator points to one', async () => {
  const check = await compileBody(
    {
      discriminator: { propertyName: 'kind', mapping: { cat: '#/components/schemas/Cat' } },
      oneOf: [{ $ref: '#/components/schemas/Cat' }, { required: ['kind'] }],
    },
    {},
    { Cat: { properties: { kind: { const: 'cat' } } } },
  );
  expect(await check.request({ kind: 'cat' })).toMatchObject({
    error: { issues: [{ in: 'body', path: '', code: 'oneOf' }] },
  });
});

it('applies allOf transformations at every level of a recursive schema', async () => {
  const check = await compileBody(
    {
      allOf: [
        {
          properties: { count: { type: 'integer', default: 1 }, next: root },
          additionalProperties: false,
        },
        { required: ['count'], properties: { count: { minimum: 1 } } },
      ],
    },
    { validateRequests: transformations },
  );
  const input = { count: '2', next: { extra: true } };
  const result = await check.request(input);
  if (result.kind !== 'valid') {
    throw new Error('Expected a valid request');
  }
  expect(result.values.body).toEqual({ count: 2, next: { count: 1 } });
  expect(input).toEqual({ count: '2', next: { extra: true } });
});

it('keeps nested access annotations independent across directions on a frozen schema', async () => {
  const schema = deepFreeze({
    $defs: {
      id: { $anchor: 'Id', readOnly: true },
      secret: { $anchor: 'Secret', writeOnly: true },
    },
    required: ['id', 'secret'],
    properties: {
      id: { $ref: '#Id' },
      secret: { $ref: '#Secret' },
      next: root,
    },
  });
  const check = await compileBody(schema, { validateResponses: true });

  expect(check.response({ id: 1, next: { id: 2 } })).toMatchObject({ kind: 'valid' });
  expect(await check.request({ secret: 'a', next: { secret: 'b' } })).toMatchObject({
    kind: 'valid',
  });
  expect(check.response({ id: 1, secret: 'a' })).toMatchObject({
    error: { issues: [{ in: 'response', path: '/secret', code: 'writeOnly' }] },
  });
  expect(await check.request({ id: 1, secret: 'a' })).toMatchObject({
    error: { issues: [{ in: 'body', path: '/id', code: 'readOnly' }] },
  });
});

it('enforces referenced access annotations and required fields in each direction', async () => {
  const schema = {
    required: ['a/b~', 'secret'],
    properties: {
      'a/b~': { $ref: '#/components/schemas/Id' },
      secret: { allOf: [{ $ref: '#/components/schemas/Secret' }] },
      next: root,
    },
  };
  const check = await compileBody(
    schema,
    { validateResponses: true },
    {
      Id: { type: 'integer', readOnly: true, default: 5 },
      Secret: { type: 'string', writeOnly: true },
    },
  );
  expect(await check.request({ secret: 'a' })).toMatchObject({ kind: 'valid' });
  expect(check.response({ 'a/b~': 1 })).toMatchObject({ kind: 'valid' });
  expect(await check.request({ secret: 'a', next: { 'a/b~': 1, secret: 'b' } })).toMatchObject({
    error: { issues: [{ in: 'body', path: '/next/a~1b~0', code: 'readOnly' }] },
  });
  expect(check.response({ 'a/b~': 1, secret: 'a' })).toMatchObject({
    error: { issues: [{ in: 'response', path: '/secret', code: 'writeOnly' }] },
  });
  expect(check.response({})).toMatchObject({
    error: { issues: [{ in: 'response', path: '/a~1b~0', code: 'required' }] },
  });
});

it.each([true, 'fast', 'full', false] as const)(
  'checks date ranges with validateFormats set to %s',
  async (validateFormats) => {
    const check = await compileBody({ type: 'string', format: 'date' }, { validateFormats });
    const result = await check.request('2026-02-31');
    expect(result.kind).toBe(validateFormats === 'full' ? 'invalid' : 'valid');
  },
);

it('overrides built-ins, checks numeric formats and ignores unknown names', async () => {
  const pattern = /^local$/g;
  pattern.lastIndex = 2;
  const customFormats = {
    email: pattern,
    even: { type: 'number', validate: (value: number) => value % 2 === 0 },
    short: (value: string) => value.length < 4,
  } as const;
  const check = await compileBody(
    {
      properties: {
        name: { format: 'email' },
        count: { format: 'even' },
        tag: { format: 'short' },
        other: { format: 'unknown' },
      },
    },
    { customFormats, validateResponses: true },
  );
  const input = { name: 'local', count: 4, tag: 'abc', other: 'ok' };
  expect(await check.request(input)).toMatchObject({ kind: 'valid' });
  expect(await check.request(input)).toMatchObject({ kind: 'valid' });
  expect(pattern.lastIndex).toBe(2);
  expect(check.response({ count: 3 })).toMatchObject({
    error: { issues: [{ in: 'response', path: '/count', code: 'format' }] },
  });
  expect(await check.request({ tag: 'long' })).toMatchObject({
    error: { issues: [{ in: 'body', path: '/tag', code: 'format' }] },
  });
});

it('removes directional fields on copies without applying their defaults', async () => {
  const check = await compileBody(
    {
      properties: {
        id: { readOnly: true, default: 10 },
        secret: { writeOnly: true },
      },
    },
    { validateRequests: transformations, validateResponses: transformations },
  );
  const body = { id: 1, secret: 'hidden' };
  const requestResult = await check.request(body);
  const responseResult = check.response(body);

  if (requestResult.kind !== 'valid' || responseResult.kind !== 'valid') {
    throw new Error('Expected a valid request and response');
  }
  expect(requestResult.values.body).toEqual({ secret: 'hidden' });
  expect(responseResult.body).toEqual({ id: 1 });
  expect(body).toEqual({ id: 1, secret: 'hidden' });
});

it('escapes unevaluated keys and preserves evaluated properties of valid alternatives', async () => {
  const check = await compileBody({
    anyOf: [{ properties: { a: true } }, { properties: { b: true } }],
    unevaluatedProperties: false,
  });

  expect(await check.request({ a: 1, b: 2 })).toMatchObject({ kind: 'valid' });
  expect(await check.request({ a: 1, 'a/~': 2 })).toMatchObject({
    error: { issues: [{ in: 'body', path: '/a~1~0', code: 'unevaluatedProperties' }] },
  });
});

it('checks alternatives on property names without changing the object', async () => {
  const check = await compileBody({
    propertyNames: { anyOf: [{ const: 'left' }, { const: 'right' }] },
  });
  const result = await check.request({ left: 1 });
  expect(result).toMatchObject({ kind: 'valid', values: { body: { left: 1 } } });
});

it('resolves external access annotations through an anchor and a reference chain', async () => {
  const check = await compileBody(
    {
      properties: { id: { $ref: '#/components/schemas/Link' } },
      required: ['id'],
    },
    {
      documentUrl: 'https://example.org/api.json',
      readDocument: async () => ({ $anchor: 'Id', type: 'integer', readOnly: true }),
    },
    { Link: { $ref: './id.json#Id' } },
  );
  expect(await check.request({})).toMatchObject({ kind: 'valid' });
  expect(await check.request({ id: 1 })).toMatchObject({
    error: { issues: [{ in: 'body', path: '/id', code: 'readOnly' }] },
  });
});

it('skips custom checks when formats are disabled', async () => {
  const check = await compileBody(
    { type: 'string', format: 'never' },
    { validateFormats: false, customFormats: { never: () => false } },
  );
  const result = await check.request('text');

  expect(result.kind).toBe('valid');
});

it.each(['oneOf', 'anyOf'])('discards a failed %s coercion at the root', async (keyword) => {
  const check = await compileBody(
    { [keyword]: [{ type: 'integer', minimum: 3 }, { const: '2' }] },
    { validateRequests: transformations },
  );
  const result = await check.request('2');

  expect(result).toMatchObject({ kind: 'valid', values: { body: '2' } });
});

it.each(['all', 'failing'] as const)(
  'isolates %s removal inside nested alternatives',
  async (removeAdditionalProperties) => {
    const first = {
      properties: { label: { const: 'first' } },
      additionalProperties: { type: 'integer' },
    };
    const second = {
      required: ['keep'],
      properties: { label: { const: 'second' }, keep: { type: 'string' } },
      additionalProperties: false,
    };
    const check = await compileBody(
      { type: 'array', items: { oneOf: [first, second] } },
      { validateRequests: { removeAdditionalProperties } },
    );
    const result = await check.request([{ label: 'second', keep: 'yes', extra: 1 }]);

    if (result.kind !== 'valid') {
      throw new Error('Expected a valid request');
    }
    expect(result.values.body).toEqual([{ label: 'second', keep: 'yes' }]);
  },
);

it('checks forbidden own keys even when property validation skips the name', async () => {
  const check = await compileBody(
    { properties: { ['__proto__']: { writeOnly: true } } },
    { validateResponses: true },
  );

  expect(check.response({})).toMatchObject({ kind: 'valid' });
  expect(check.response({ ['__proto__']: 'hidden' })).toMatchObject({
    error: { issues: [{ in: 'response', path: '/__proto__', code: 'writeOnly' }] },
  });
});

it('counts properties after stripping forbidden fields', async () => {
  const check = await compileBody(
    { minProperties: 1, properties: { secret: { writeOnly: true } } },
    { validateResponses: { removeAdditionalProperties: true } },
  );

  expect(check.response({ secret: 'hidden' })).toMatchObject({
    error: { issues: [{ in: 'response', path: '', code: 'minProperties' }] },
  });
});

it('stops at the first invalid item in each alternative by default', async () => {
  const check = await compileBody({
    anyOf: [{ type: 'array', items: { type: 'integer' } }, { type: 'string' }],
  });

  expect(await check.request(['a', 'b'])).toMatchObject({
    error: {
      issues: [
        { in: 'body', path: '/0', code: 'type' },
        { in: 'body', path: '', code: 'type' },
        { in: 'body', path: '', code: 'anyOf' },
      ],
    },
  });
});

it('keeps object values intact when propertyNames references alternatives', async () => {
  const check = await compileBody(
    { propertyNames: { $ref: '#/components/schemas/Key' } },
    {},
    {
      Key: { anyOf: [{ $ref: '#/components/schemas/Left' }, { const: 'right' }] },
      Left: { const: 'left' },
    },
  );
  const result = await check.request({ left: 1 });
  if (result.kind !== 'valid') {
    throw new Error('Expected a valid request');
  }
  expect(result.values.body).toEqual({ left: 1 });
});

it('reports invalid property names with escaped pointers', async () => {
  const check = await compileBody({
    propertyNames: { anyOf: [{ const: 'left' }, { const: 'right' }] },
  });

  expect(await check.request({ 'a/~': 1 })).toMatchObject({
    error: {
      issues: [
        { in: 'body', path: '/a~1~0', code: 'const' },
        { in: 'body', path: '/a~1~0', code: 'const' },
        { in: 'body', path: '/a~1~0', code: 'anyOf' },
        { in: 'body', path: '/a~1~0', code: 'propertyNames' },
      ],
    },
  });
});

it('rejects truthy non-boolean results from JavaScript format checks', async () => {
  const check = await compileBody(
    { type: 'string', format: 'custom' },
    // @ts-expect-error JavaScript callers can return a Promise from an ordinary function.
    { customFormats: { custom: () => Promise.resolve(false) } },
  );

  expect(await check.request('text')).toMatchObject({
    error: { issues: [{ in: 'body', path: '', code: 'format' }] },
  });
});

it('leaves defaults out of unrelated contains trials', async () => {
  const check = await compileBody({
    contains: { properties: { extra: { default: true } } },
  });

  const result = await check.request([{}]);
  if (result.kind !== 'valid') {
    throw new Error('Expected a valid request');
  }
  expect(result.values.body).toEqual([{}]);
});
