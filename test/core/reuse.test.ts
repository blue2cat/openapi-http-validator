import { expect, it } from 'vitest';

import { loadSource } from '../../src/core/documents/source.ts';
import { createCompiler } from '../../src/core/schema/compiler.ts';
import { createValidator } from '../../src/index.ts';

const root = {
  openapi: '3.1.0',
  info: { title: 'Reuse', version: '1' },
  paths: {},
};

it('shares flat schemas and bare references within a policy and preserves siblings', async () => {
  const reference = { $ref: '#/components/schemas/A' };
  const schemas = {
    A: { type: 'string', enum: ['one', 'two'] },
    B: { type: 'string', enum: ['one', 'two'] },
    C: reference,
    D: { ...reference },
    E: { ...reference, minLength: 4 },
  };
  const source = await loadSource({ ...root, components: { schemas } });
  const compile = createCompiler(source, {});
  const checks = new Map<string, ReturnType<typeof compile>>();
  for (const entry of source.schemaEntries) {
    checks.set(entry.pointer, compile(entry));
  }

  const prefix = '/components/schemas/';
  expect(checks.size).toBe(5);
  expect(checks.get(prefix + 'A')).toBe(checks.get(prefix + 'B'));
  expect(checks.get(prefix + 'C')).toBe(checks.get(prefix + 'D'));
  expect(checks.get(prefix + 'E')).not.toBe(checks.get(prefix + 'C'));
});

it('keeps the issue location of each parameter using a shared validator', async () => {
  const parameters = ['first', 'second'].map((name) => ({
    name,
    in: 'query',
    schema: { type: 'integer', minimum: 1 },
  }));
  const get = { parameters, responses: { 200: { description: 'OK' } } };
  const spec = { ...root, paths: { '/': { get } } };
  const validator = await createValidator(spec, { validateRequests: { collectAllIssues: true } });

  const result = await validator.validateRequest({
    method: 'GET',
    path: '/',
    query: 'first=0&second=0',
  });

  expect.assert(result.kind === 'invalid');
  expect(result.error.issues).toMatchObject([
    { in: 'query', path: '/first', code: 'minimum' },
    { in: 'query', path: '/second', code: 'minimum' },
  ]);
});

it('resolves the same relative reference independently in separate files', async () => {
  const documents = new Map<string, unknown>();
  for (const [name, type] of [
    ['a', 'integer'],
    ['b', 'string'],
  ] as const) {
    documents.set('https://example.org/' + name + '/schema', { $ref: 'type' });
    documents.set('https://example.org/' + name + '/type', { type });
  }

  const schemas = { A: { $ref: 'a/schema' }, B: { $ref: 'b/schema' } };
  const source = await loadSource(
    { ...root, components: { schemas } },
    {
      documentUrl: 'https://example.org/api',
      readDocument: async (url) => documents.get(url),
    },
  );
  const compile = createCompiler(source, {});
  const entries = source.schemaEntries.filter((entry) => entry.url.endsWith('/schema'));
  expect(entries).toHaveLength(2);

  for (const entry of entries) {
    const check = compile(entry);
    const result = check(1, { location: 'body', pointer: '' }, []);
    expect(result.ok).toBe(entry.url.endsWith('/a/schema'));
  }
});

it('keeps enum values distinct when an array supplies custom JSON serialization', async () => {
  const values = ['two'];
  Object.defineProperty(values, 'toJSON', { value: () => ['one'] });
  const schemas = { A: { enum: ['one'] }, B: { enum: values } };
  const source = await loadSource({ ...root, components: { schemas } });
  const compile = createCompiler(source, {});
  const target = { location: 'body', pointer: '' } as const;

  for (const entry of source.schemaEntries) {
    const check = compile(entry);
    const result = check('two', target, []);

    expect(result.ok).toBe(entry.pointer === '/components/schemas/B');
  }
});
