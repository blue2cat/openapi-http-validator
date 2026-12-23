import { fileURLToPath } from 'node:url';

import { expect, it, vi } from 'vitest';

import { middleware } from '../src/express.ts';
import { createValidator } from '../src/index.ts';
import { deepFreeze, fixtureUrl } from './parity/helpers.ts';

const documentUrl = 'https://example.org/api.yaml';

it('validates a request against the inherited NewPet schema in the EOV file', async () => {
  const url = fixtureUrl('eov/resources/openapi.yaml');
  const apiSpec = fileURLToPath(url);
  const validator = await middleware({ apiSpec }).ready;

  const result = await validator.validateRequest({
    method: 'POST',
    path: '/v1/pets',
    headers: { 'content-type': 'application/json' },
    body: {},
  });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'body', path: '/name', code: 'required' }] },
  });
});

it('checks both slashless parameter references in the EOV file', async () => {
  const url = fixtureUrl('eov/resources/path.level.parameters.yaml');
  const apiSpec = fileURLToPath(url);
  const validator = await middleware({ apiSpec }).ready;

  const result = await validator.validateRequest({
    method: 'GET',
    path: '/v1/path_level_parameters',
    query: 'pathLevel=one',
  });

  expect(result).toMatchObject({
    kind: 'invalid',
    error: { issues: [{ in: 'query', path: '/operationLevel', code: 'required' }] },
  });
});

function parameterSpec(openapi: string) {
  const get = {
    parameters: [{ $ref: '#components/parameters/Limit' }],
    responses: { '200': { description: 'OK' } },
  };
  return deepFreeze({
    openapi,
    info: { title: 'Pets', version: '1' },
    paths: { '/pets': { get } },
    components: { parameters: { $ref: 'parameters.yaml' } },
  });
}

it.each(['3.0.3', '3.1.0'])(
  'loads inherited parameters once for a frozen %s object',
  async (version) => {
    const apiSpec = parameterSpec(version);
    const readDocument = vi.fn<(url: string) => Promise<unknown>>(async () => ({
      Limit: { name: 'limit', in: 'query', schema: { type: 'integer' } },
    }));
    const validator = await middleware({ apiSpec, documentUrl, readDocument }).ready;
    expect(readDocument.mock.calls).toEqual([['https://example.org/parameters.yaml']]);

    const result = await validator.validateRequest({
      method: 'GET',
      path: '/pets',
      query: 'limit=7',
    });
    expect(result).toMatchObject({ kind: 'valid', values: { query: { limit: 7 } } });
    expect(readDocument).toHaveBeenCalledTimes(1);
  },
);

it('keeps reference extensions out of the core', async () => {
  const spec = parameterSpec('3.0.3');
  await expect(createValidator(spec)).rejects.toMatchObject({ code: 'invalid_reference' });
});

it('rejects invalid local entries before reading an inherited map', async () => {
  const spec = parameterSpec('3.1.0');
  const parameters = { ...spec.components.parameters, Broken: 42 };
  const apiSpec = { ...spec, components: { parameters } };
  const readDocument = vi.fn<(url: string) => Promise<unknown>>();

  const { ready } = middleware({ apiSpec, documentUrl, readDocument });

  await expect(ready).rejects.toMatchObject({
    code: 'invalid_document',
    pointer: '/components/parameters/Broken',
  });
  expect(readDocument).not.toHaveBeenCalled();
});

it('checks inherited parameter definitions at their original location', async () => {
  const apiSpec = parameterSpec('3.1.0');
  const invalid = { name: 42, in: 'query', schema: { type: 'integer' } };
  const readDocument = async () => ({ Limit: invalid });

  const { ready } = middleware({ apiSpec, documentUrl, readDocument });

  await expect(ready).rejects.toMatchObject({
    code: 'invalid_document',
    url: 'https://example.org/parameters.yaml',
    pointer: '/Limit/name',
  });
});

it('checks component names after expanding a map', async () => {
  const apiSpec = parameterSpec('3.1.0');
  const limit = { name: 'limit', in: 'query', schema: { type: 'integer' } };
  const readDocument = async () => ({ Limit: limit, 'invalid name': limit });

  const { ready } = middleware({ apiSpec, documentUrl, readDocument });

  await expect(ready).rejects.toMatchObject({
    code: 'invalid_document',
    pointer: '/components/parameters',
  });
});

it('keeps local overrides and resolves inherited references relative to their source', async () => {
  const spec = parameterSpec('3.1.0');
  const parameters = {
    $ref: 'shared/parameters.yaml',
    Sort: { name: 'sort', in: 'query', schema: { type: 'string' } },
  };
  const get = {
    ...spec.paths['/pets'].get,
    parameters: [
      { $ref: '#/components/parameters/Limit' },
      { $ref: '#/components/parameters/Sort' },
    ],
  };
  const apiSpec = deepFreeze({ ...spec, components: { parameters }, paths: { '/pets': { get } } });
  const shared = {
    Limit: { $ref: 'limit.yaml' },
    Sort: { name: 'sort', in: 'query', schema: { type: 'integer' } },
  };
  const limit = { name: 'limit', in: 'query', schema: { type: 'integer' } };
  const files: Record<string, unknown> = {
    'https://example.org/shared/parameters.yaml': shared,
    'https://example.org/shared/limit.yaml': limit,
  };
  const readDocument = async (url: string) => files[url];
  const validator = await middleware({ apiSpec, documentUrl, readDocument }).ready;

  const result = await validator.validateRequest({
    method: 'GET',
    path: '/pets',
    query: 'limit=7&sort=name',
  });

  expect(result).toMatchObject({ kind: 'valid', values: { query: { limit: 7, sort: 'name' } } });
});
