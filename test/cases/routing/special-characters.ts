import type { Case } from '../types.ts';

const clone = 'eov/inline/1022.yaml';
const cloneFrom = (title: string): string => `1022.spec.ts › express-openapi-validator › ${title}`;
const cloneOptions = { validateResponses: true, wildcardPaths: true };

const literals = 'eov/resources/1275.yaml';
const literalsFrom = (title: string): string =>
  `1275.spec.ts › #1275 - literal special characters in paths › ${title}`;
// EOV always parses wildcard templates; these check that literal characters survive that.
const literalsOptions = { wildcardPaths: true };

export const specialCharacterCases: readonly Case[] = [
  {
    id: 'routing/template-beside-template-with-suffix',
    from: cloneFrom('GET /test/{id} should return 200'),
    spec: clone,
    options: cloneOptions,
    request: { method: 'GET', url: '/api/test/abc123' },
    respond: { body: { id: 'id-test', label: 'label' } },
    expect: { status: 200, route: '/api/test/{id}', validated: { path: { id: 'abc123' } } },
  },
  {
    id: 'routing/template-with-literal-suffix',
    from: cloneFrom('POST /test/{id}:clone should return 200'),
    spec: clone,
    options: cloneOptions,
    request: { method: 'POST', url: '/api/test/abc123:clone', json: { id: 10 } },
    respond: { body: { id: 'id-test' } },
    expect: {
      status: 200,
      route: '/api/test/{id}:clone',
      validated: { path: { id: 'abc123' }, body: { id: 10 } },
    },
  },
  {
    id: 'routing/template-with-literal-suffix-validates-body',
    from: cloneFrom('POST /test/{id}:clone should return 400'),
    spec: clone,
    options: cloneOptions,
    request: { method: 'POST', url: '/api/test/abc123:clone', json: { id: 'abc123' } },
    expect: { status: 400, issues: [{ in: 'body', path: '/id', code: 'type' }] },
  },
  {
    id: 'routing/literal-path-beside-special-characters',
    from: literalsFrom('should not break unrelated routes'),
    spec: literals,
    options: literalsOptions,
    request: { method: 'GET', url: '/v1/health' },
    expect: { status: 200, route: '/v1/health' },
  },
  {
    id: 'routing/literal-parentheses-and-quotes',
    from: literalsFrom('should match literal parentheses and quotes'),
    spec: literals,
    options: literalsOptions,
    request: { method: 'GET', url: "/v1/People('ann')" },
    expect: { status: 200, route: "/v1/People('{name}')", validated: { path: { name: 'ann' } } },
  },
  {
    id: 'routing/literal-parentheses-and-exclamation-mark',
    from: literalsFrom('should match literal parentheses and exclamation mark'),
    spec: literals,
    options: literalsOptions,
    request: { method: 'GET', url: '/v1/Orders(42)/Items!' },
    expect: { status: 200, route: '/v1/Orders({id})/Items!', validated: { path: { id: 42 } } },
  },
  {
    id: 'routing/literal-plus',
    from: literalsFrom('should match a literal plus'),
    spec: literals,
    options: literalsOptions,
    request: { method: 'GET', url: '/v1/files/7+meta' },
    expect: { status: 200, route: '/v1/files/{id}+meta', validated: { path: { id: 7 } } },
  },
  {
    id: 'routing/literal-asterisk-and-brackets',
    from: literalsFrom('should match a literal asterisk and brackets'),
    spec: literals,
    options: literalsOptions,
    request: { method: 'GET', url: '/v1/a*b/[7]' },
    expect: { status: 200, route: '/v1/a*b/[{id}]', validated: { path: { id: 7 } } },
  },
  {
    id: 'routing/literal-asterisk-not-wildcard',
    from: literalsFrom('should not treat a literal asterisk as a wildcard'),
    spec: literals,
    options: literalsOptions,
    request: { method: 'GET', url: '/v1/aXb/[7]' },
    expect: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
  },
  {
    id: 'routing/special-characters-path-param-validated',
    from: literalsFrom('should still validate path params'),
    spec: literals,
    options: literalsOptions,
    request: { method: 'GET', url: '/v1/Orders(abc)/Items!' },
    expect: { status: 400, issues: [{ in: 'path', path: '/id', code: 'type' }] },
  },
  {
    id: 'routing/path-param-name-with-hyphen',
    from: literalsFrom('should keep param names that are not plain identifiers'),
    spec: literals,
    options: literalsOptions,
    request: { method: 'GET', url: '/v1/users/ann' },
    expect: {
      status: 200,
      route: '/v1/users/{user-id}',
      validated: { path: { 'user-id': 'ann' } },
    },
  },
];
