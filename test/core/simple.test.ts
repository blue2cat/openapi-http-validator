import { expect, it } from 'vitest';

import { createValidator } from '../../src/index.ts';

const strings = { type: 'array', items: { type: 'string' } };
const counts = { type: 'array', items: { type: 'integer' } };
const object = { type: 'object', properties: { size: { type: 'integer' } } };
const parameters = [
  { in: 'path', name: 'tags', required: true, schema: strings },
  { in: 'path', name: 'filter', required: true, schema: object, explode: true },
  { in: 'header', name: 'X-Count', required: true, schema: { type: 'integer' } },
  { in: 'header', name: 'X-Ids', style: 'simple', schema: counts },
  { in: 'header', name: 'X-Filter', schema: object },
  { in: 'header', name: 'X-Options', schema: object, explode: true },
  { in: 'header', name: 'X-Text', schema: { type: 'string' } },
  ...['Accept', 'Content-Type', 'Authorization'].map((name) => ({
    in: 'header',
    name,
    required: true,
    schema: { type: 'string' },
  })),
];
const responses = { 200: { description: 'OK' } };
const spec = {
  openapi: '3.1.0',
  info: { title: 'Simple', version: '1' },
  paths: { '/{tags}/{filter}': { get: { parameters, responses } } },
};
const validator = await createValidator(spec, { requests: { allErrors: true } });
const request = { method: 'GET', path: '/a%2Cb,c/size=2,a%3Db=x%2Cy' };

it('splits raw path captures and leaves match results as strings', async () => {
  const match = validator.match(request.method, request.path);
  const result = await validator.validateRequest({ ...request, headers: { 'x-count': '4' } });

  expect(match).toMatchObject({ pathParams: { tags: 'a,b,c', filter: 'size=2,a=b=x,y' } });
  expect(result).toMatchObject({
    kind: 'valid',
    values: { path: { tags: ['a,b', 'c'], filter: { size: 2, 'a=b': 'x,y' } } },
  });
});

it('validates simple headers on a normalized copy', async () => {
  const headers = Object.freeze({
    'X-COUNT': '0',
    'x-ids': Object.freeze(['1, 2', '3']),
    'X-Filter': 'size, 4, label, a%2Cb',
    'X-Options': 'size=5, label=b=c',
    'X-Text': 'a,b',
    Extra: 'keep',
  });
  const result = await validator.validateRequest({ ...request, headers });

  expect(result).toMatchObject({
    kind: 'valid',
    values: {
      headers: {
        'x-count': 0,
        'x-ids': [1, 2, 3],
        'x-filter': { size: 4, label: 'a%2Cb' },
        'x-options': { size: 5, label: 'b=c' },
        'x-text': 'a,b',
        extra: 'keep',
      },
    },
  });
});

it('reports missing headers and malformed or repeated object fields', async () => {
  const headers = { 'x-ids': '1,no', 'x-filter': 'size,1,label', 'x-options': 'label' };
  const result = await validator.validateRequest({ ...request, path: '/a/k=1,%6B=2', headers });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: {
      status: 400,
      issues: [
        { in: 'path', path: '/filter', code: 'type' },
        { in: 'header', path: '/x-count', code: 'required' },
        { in: 'header', path: '/x-ids/1', code: 'type' },
        { in: 'header', path: '/x-filter', code: 'type' },
        { in: 'header', path: '/x-options', code: 'type' },
      ],
    },
  });
});

it('combines repeated lines across header name casing in input order', async () => {
  const headers = {
    'X-Count': '4',
    'x-count': undefined,
    'X-Ids': Object.freeze(['1', '2']),
    'x-ids': '3',
    'X-Text': 'first',
    'x-text': ['second', 'third'],
  };
  const result = await validator.validateRequest({ ...request, headers });

  expect(result).toMatchObject({
    kind: 'valid',
    values: { headers: { 'x-count': 4, 'x-ids': [1, 2, 3], 'x-text': 'first, second, third' } },
  });
});

it('validates earlier lines even when a later line uses different casing', async () => {
  const headers = { 'x-count': '4', 'X-Ids': 'bad', 'x-ids': '2' };
  const result = await validator.validateRequest({ ...request, headers });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'header', path: '/x-ids/0', code: 'type' }] },
  });
});

it('distinguishes zero header lines from an empty field value', async () => {
  const missing = await validator.validateRequest({ ...request, headers: { 'x-count': [] } });
  const headers = { 'x-count': '4', 'x-text': [''], 'x-ids': [] };
  const present = await validator.validateRequest({ ...request, headers });

  expect(missing).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'header', path: '/x-count', code: 'required' }] },
  });
  expect(present).toMatchObject({
    kind: 'valid',
    values: { headers: { 'x-text': '' } },
  });
});
