import { expect, it } from 'vitest';

import { loadSource } from '../../src/core/documents/source.ts';
import { compileOperations } from '../../src/core/operations.ts';
import { compileRouter } from '../../src/core/routing/router.ts';
import type { ValidatorOptions } from '../../src/core/types.ts';

const get = { responses: {} };
async function router(paths: unknown, options: ValidatorOptions = {}, servers: unknown = []) {
  const source = await loadSource({ openapi: '3.1.0', paths, servers }, { validateSpec: false });
  const operations = compileOperations(source, ({ operation }) => operation.path);
  return compileRouter(operations, options);
}

it('prefers literals but retries templates after a dead end', async () => {
  const match = await router({
    '/{group}/{id}': { get },
    '/pets/new': { get },
    '/pets/old/info': { get },
  });
  expect(match('get', '/pets/new')).toMatchObject({
    kind: 'matched',
    compiled: { prepared: '/pets/new' },
    rawParams: {},
  });
  expect(match('GET', '/pets/old')).toMatchObject({ rawParams: { group: 'pets', id: 'old' } });
});

it('rejects equivalent templates even with different parameter names and methods', async () => {
  await expect(
    router({ '/pets/{id}': { get }, '/pets/{name}': { post: get } }),
  ).rejects.toMatchObject({ code: 'invalid_document', pointer: '/paths/~1pets~1{name}' });
});

it('ranks embedded literals by length and resolves ties in declaration order', async () => {
  const match = await router({
    '/{any}': { get },
    '/a{id}': { get },
    '/{other}z': { get },
    '/{name}:clone': { get },
  });
  expect(match('GET', '/abz')).toMatchObject({ rawParams: { id: 'bz' } });
  expect(match('GET', '/ab:clone')).toMatchObject({ rawParams: { name: 'ab' } });
});

it('keeps encoded delimiters and separators intact inside literal punctuation', async () => {
  const match = await router(
    { "/a*b/People('{name}')/[{left}+{right}]": { get } },
    { wildcardPaths: true },
  );
  expect(match('GET', "/a*b/People('A%2FB')/[x%2Cy+z%3B]")).toMatchObject({
    rawParams: { name: 'A%2FB', left: 'x%2Cy', right: 'z%3B' },
  });
  expect(match('GET', "/aXb/People('A')/[x+y]")).toMatchObject({ error: { status: 404 } });
});

it.each(['{rest}*', '{rest}(*)', '*rest'])(
  'requires opt-in and a nonempty tail for %s',
  async (template) => {
    const paths = { ['/files/' + template]: { get }, '/files/{id}': { get } };
    const enabled = await router(paths, { wildcardPaths: true });
    const disabled = await router(paths);
    expect(enabled('GET', '/files/a/b')).toMatchObject({ rawParams: { rest: 'a/b' } });
    expect(enabled('GET', '/files/a')).toMatchObject({ rawParams: { id: 'a' } });
    expect(enabled('GET', '/files/')).toMatchObject({ error: { status: 404 } });
    expect(disabled('GET', '/files/a/b')).toMatchObject({ error: { status: 404 } });
  },
);

it('preserves capture case and parameter names under case folding', async () => {
  const paths = { '/Pets/{petId}:Clone': { get } };
  const match = await router(paths);
  const insensitive = await router(paths, { caseSensitivePaths: false, strictTrailingSlash: true });
  expect(match('GET', '/Pets/Ab:Clone/')).toMatchObject({ rawParams: { petId: 'Ab' } });
  expect(match('GET', '/pets/Ab:clone')).toMatchObject({ error: { status: 404 } });
  expect(insensitive('GET', '/pets/Ab:clone')).toMatchObject({ rawParams: { petId: 'Ab' } });
  expect(insensitive('GET', '/pets/Ab:clone/')).toMatchObject({ error: { status: 404 } });
});

it('uses enum and default values within a server segment and respects boundaries', async () => {
  const server = {
    url: 'https://{host}/api/v{version}:{store}/',
    variables: {
      host: { default: 'example.org' },
      version: { enum: ['1', '12'], default: '1' },
      store: { default: 'books' },
    },
  };
  const match = await router({ '/': { get } }, {}, [server]);
  expect(match('GET', '/api/v12:books/')).toMatchObject({
    kind: 'matched',
    basePath: '/api/v12:books',
  });
  expect(match('GET', '/api/v3:books/')).toEqual({ kind: 'skipped', reason: 'unmanaged' });
  expect(match('GET', '/api/v1:bookshelf/')).toEqual({ kind: 'skipped', reason: 'unmanaged' });
});

it('drops a trailing slash that a server variable value leaves on the base', async () => {
  const servers = [
    { url: '/api/{stage}', variables: { stage: { enum: ['', 'beta'], default: '' } } },
    { url: '/{version}', variables: { version: { default: 'v1/' } } },
  ];
  const match = await router({ '/': { get }, '/pets': { get } }, {}, servers);

  expect(match('GET', '/api/pets')).toMatchObject({ kind: 'matched', basePath: '/api' });
  expect(match('GET', '/api')).toMatchObject({
    kind: 'matched',
    basePath: '/api',
    compiled: { prepared: '/' },
  });
  expect(match('GET', '/api/beta/pets')).toMatchObject({ basePath: '/api/beta' });
  expect(match('GET', '/v1/pets')).toMatchObject({ kind: 'matched', basePath: '/v1' });
  expect(match('GET', '/apix/pets')).toEqual({ kind: 'skipped', reason: 'unmanaged' });
});

it('tries longer effective servers first and falls back on a miss', async () => {
  const paths = {
    '/v1/pets': { get },
    '/v1/users': { get },
    '/pets': { servers: [{ url: 'api/v1' }], get, post: { ...get, servers: [{ url: '/write' }] } },
  };
  const match = await router(paths, {}, [{ url: '/api' }]);
  expect(match('GET', '/api/v1/pets')).toMatchObject({
    basePath: '/api/v1',
    compiled: { prepared: '/pets' },
  });
  expect(match('GET', '/api/v1/users')).toMatchObject({ basePath: '/api' });
  expect(match('POST', '/write/pets')).toMatchObject({ basePath: '/write' });
  expect(match('POST', '/api/v1/pets')).toMatchObject({
    error: { status: 405, headers: { Allow: 'GET' } },
  });
});

it.each(['HEAD', 'OPTIONS'])('only matches explicitly declared %s operations', async (method) => {
  const match = await router({
    '/{name}': { head: get, options: get },
    '/pets': { get, post: get },
  });
  expect(match(method, '/users')).toMatchObject({
    kind: 'matched',
    compiled: { operation: { method } },
  });
  expect(match(method, '/pets')).toMatchObject({
    kind: 'invalid',
    error: {
      status: 405,
      headers: { Allow: 'GET, POST' },
      issues: [{ in: 'method', path: '', code: 'method_not_allowed' }],
    },
  });
});

it('distinguishes malformed and missing paths inside managed bases', async () => {
  const match = await router({ '/{id}': { get } }, {}, [{ url: '/api' }]);
  expect(match('GET', '/api/%E0%A4%A')).toMatchObject({
    error: { status: 400, issues: [{ in: 'path', path: '', code: 'malformed_uri' }] },
  });
  expect(match('GET', '/api/a/b')).toMatchObject({
    error: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
  });
  expect(match('GET', '/other/%')).toEqual({ kind: 'skipped', reason: 'unmanaged' });
});

it.each([
  'http://example.org/v1/admin',
  '*',
  '/v1\\admin',
  '/v1/admin#/public',
  '/v1/admin?/public',
  '/v1/admin\t',
  '/v1/caf\u00e9',
])('rejects %j before ignoring or skipping it', async (path) => {
  const paths = { '/admin': { get }, '/{page}': { get } };
  const options = { ignorePaths: /\/public$/, ignoreUndocumented: true };
  const match = await router(paths, options, [{ url: '/v1' }]);

  expect(match('GET', path)).toMatchObject({
    error: { status: 400, issues: [{ in: 'path', path: '', code: 'malformed_uri' }] },
  });
});

it('isolates stateful ignore patterns and skips undocumented paths and methods', async () => {
  const ignorePaths = /^\/skip/g;
  ignorePaths.lastIndex = 2;
  const match = await router({ '/pets': { get } }, { ignorePaths, ignoreUndocumented: true });
  const predicate = await router({ '/pets': { get } }, { ignorePaths: (path) => path === '/pets' });
  expect(predicate('GET', '/pets')).toEqual({ kind: 'skipped', reason: 'ignored' });
  for (let index = 0; index < 2; index++) {
    expect(match('GET', '/skip/%')).toEqual({ kind: 'skipped', reason: 'ignored' });
  }
  expect(ignorePaths.lastIndex).toBe(2);
  expect(match('GET', '/unknown')).toEqual({ kind: 'skipped', reason: 'undocumented' });
  expect(match('POST', '/pets')).toEqual({ kind: 'skipped', reason: 'undocumented' });
  expect(match('GET', '/%')).toMatchObject({ error: { status: 400 } });
});

it('combines methods for the same literal and default-valued base', async () => {
  const servers = [{ url: '/v{version}', variables: { version: { default: '1' } } }];
  const match = await router(
    { '/pets': { get, post: { ...get, servers: [{ url: '/v1' }] } } },
    {},
    servers,
  );
  expect(match('POST', '/v1/pets')).toMatchObject({ kind: 'matched', basePath: '/v1' });
  expect(match('DELETE', '/v1/pets')).toMatchObject({ error: { headers: { Allow: 'GET, POST' } } });
});

it('rejects a missing server variable default at startup', async () => {
  await expect(router({ '/pets': { get } }, {}, [{ url: '/v{version}' }])).rejects.toMatchObject({
    code: 'invalid_document',
    pointer: '/paths/~1pets',
  });
});

it.each(['//{host}:{port}/api/?q={query}', 'https://example.org/api/#{fragment}'])(
  'only expands variables in the server path of %s',
  async (url) => {
    const match = await router({ '/pets': { get } }, {}, [{ url }]);

    expect(match('GET', '/api/pets')).toMatchObject({ kind: 'matched', basePath: '/api' });
  },
);

it.each([
  ['{scheme}://api.example.org/v1', { scheme: { enum: ['http', 'https'], default: 'https' } }],
  [
    '{scheme}://{host}:{port}/v1',
    { scheme: { default: 'https' }, host: { default: 'a' }, port: { default: '1' } },
  ],
  [
    '{origin}/v1',
    {
      origin: {
        enum: ['https://api.example.org', '//localhost:8080'],
        default: '//localhost:8080',
      },
    },
  ],
])('finds the server path after a templated scheme or origin in %s', async (url, variables) => {
  const match = await router({ '/pets': { get } }, {}, [{ url, variables }]);

  expect(match('GET', '/v1/pets')).toMatchObject({ kind: 'matched', basePath: '/v1' });
});

it('keeps the path that each origin variable value contributes', async () => {
  const origin = {
    enum: ['https://a.example.org/base?debug', 'https://b.example.org'],
    default: 'https://b.example.org',
  };
  const match = await router({ '/pets': { get } }, {}, [
    { url: '{origin}/v1', variables: { origin } },
  ]);

  expect(match('GET', '/base/v1/pets')).toMatchObject({ kind: 'matched', basePath: '/base/v1' });
  expect(match('GET', '/v1/pets')).toMatchObject({ kind: 'matched', basePath: '/v1' });
  expect(match('GET', '/other/v1/pets')).toEqual({ kind: 'skipped', reason: 'unmanaged' });
});

it('treats a leading variable without an origin as part of the path', async () => {
  const servers = [{ url: '{stage}/v1', variables: { stage: { default: 'beta' } } }];
  const match = await router({ '/pets': { get } }, {}, servers);

  expect(match('GET', '/beta/v1/pets')).toMatchObject({ kind: 'matched', basePath: '/beta/v1' });
});

it.each([
  ['/pets/{petId}', { get: { ...get, parameters: [{ name: 'petid', in: 'path' }] } }],
  ['/pets', { parameters: [{ name: 'id', in: 'path' }], get }],
])('rejects a path parameter that %s does not contain', async (path, item) => {
  const pointer = '/paths/' + path.replaceAll('/', '~1');

  await expect(router({ [path]: item })).rejects.toMatchObject({
    code: 'invalid_document',
    pointer,
  });
});

it('accepts path parameters named by templates and wildcards', async () => {
  const parameters = [
    { name: 'id', in: 'path' },
    { name: 'rest', in: 'path' },
    { name: 'id', in: 'query' },
  ];
  const paths = { '/pets/{id}/*rest': { get: { ...get, parameters } } };
  const match = await router(paths, { wildcardPaths: true });

  expect(match('GET', '/pets/1/a/b')).toMatchObject({ rawParams: { id: '1', rest: 'a/b' } });
});

it('rejects adjacent placeholders without a literal delimiter', async () => {
  const paths = { '/{first}{second}': { get } };

  await expect(router(paths)).rejects.toMatchObject({
    code: 'invalid_document',
    pointer: '/paths/~1{first}{second}',
  });
});
