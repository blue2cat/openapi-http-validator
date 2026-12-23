import type { Case } from '../types.ts';

const spec = 'eov/resources/wildcard.path.params.yaml';
const from = (title: string): string =>
  `wildcard.path.params.spec.ts › wildcard path params › ${title}`;
const options = { wildcardPaths: true };
const notFound = { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] } as const;

export const wildcardCases: readonly Case[] = [
  {
    id: 'routing/template-beside-wildcards',
    from: from('should allow path param without wildcard'),
    spec,
    options,
    request: { method: 'GET', url: '/v1/d1/my-id' },
    expect: { status: 200, route: '/v1/d1/{id}', validated: { path: { id: 'my-id' } } },
  },
  {
    id: 'routing/wildcard-matches-slashes',
    from: from('should allow path param with slashes "/" using wildcard'),
    spec,
    options,
    request: { method: 'GET', url: '/v1/d2/some/long/path' },
    expect: {
      status: 200,
      route: '/v1/d2/{path}(*)',
      validated: { path: { path: 'some/long/path' } },
    },
  },
  {
    id: 'routing/wildcard-needs-a-segment',
    from: from('should return not found if no path is specified'),
    spec,
    options,
    request: { method: 'GET', url: '/v1/d2' },
    expect: notFound,
  },
  {
    id: 'routing/wildcard-empty-after-slash',
    from: from('should return not found if no path is specified'),
    spec,
    options,
    request: { method: 'GET', url: '/v1/d2/' },
    expect: notFound,
  },
  {
    id: 'routing/wildcard-star-suffix-with-query',
    from: from('should return 200 when wildcard path includes all required params'),
    spec,
    options,
    request: { method: 'GET', url: '/v1/d3/long/path/file.csv?qp=present' },
    expect: {
      status: 200,
      route: '/v1/d3/{path}*',
      validated: { path: { path: 'long/path/file.csv' }, query: { qp: 'present' } },
    },
  },
  {
    id: 'routing/wildcard-validates-query',
    from: from('should 400 when wildcard path is missing a required query param'),
    spec,
    options,
    request: { method: 'GET', url: '/v1/d3/long/path/file.csv' },
    expect: { status: 400, issues: [{ in: 'query', path: '/qp', code: 'required' }] },
  },
  {
    id: 'routing/wildcard-root-is-its-own-path',
    from: from('should return 200 if root of an existing wildcard route is defined'),
    spec,
    options,
    request: { method: 'GET', url: '/v1/d3' },
    expect: { status: 200, route: '/v1/d3' },
  },
  {
    id: 'routing/wildcard-after-template-and-literal',
    from: from(
      'should return 200 when wildcard path includes all required params and multiple path params',
    ),
    spec,
    options,
    request: { method: 'GET', url: '/v1/d4/one/spaced/two/three/four' },
    expect: {
      status: 200,
      route: '/v1/d4/{multi}/spaced/{path}(*)',
      validated: { path: { multi: 'one', path: 'two/three/four' } },
    },
  },
  {
    id: 'routing/wildcard-after-template',
    from: from(
      'should return 200 when wildcard path includes all required params and multiple path params (2)',
    ),
    spec,
    options,
    request: { method: 'GET', url: '/v1/d5/one/two/three/four' },
    expect: {
      status: 200,
      route: '/v1/d5/{multi}/{path}(*)',
      validated: { path: { multi: 'one', path: 'two/three/four' } },
    },
  },
  {
    id: 'routing/wildcard-name-prefix',
    from: '1022.spec.ts › express-openapi-validator › GET /some/test with wildcard should return 200',
    spec: 'eov/inline/1022.yaml',
    options: { validateResponses: true, wildcardPaths: true },
    request: { method: 'GET', url: '/api/some/test/stuff' },
    expect: {
      status: 200,
      route: '/api/some/*wildcard',
      validated: { path: { wildcard: 'test/stuff' } },
    },
  },
];
