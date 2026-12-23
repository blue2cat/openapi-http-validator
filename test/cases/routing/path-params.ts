import type { Case } from '../types.ts';

const spec = 'eov/resources/path.params.yaml';
const options = { validateResponses: true };
const from = (title: string): string => `path.params.spec.ts › path params › ${title}`;

export const pathParamCases: readonly Case[] = [
  {
    id: 'routing/path-param-percent-decoded',
    web: true,
    from: from('should url decode path parameters (type level)'),
    spec,
    options,
    request: { method: 'GET', url: '/v1/users/c%20dimascio' },
    respond: { body: { id: 'c dimascio' } },
    expect: { status: 200, validated: { path: { id: 'c dimascio' } } },
  },
  {
    id: 'routing/path-item-param-percent-decoded',
    from: from('should url decode path parameters (path level)'),
    spec,
    options,
    request: { method: 'GET', url: '/v1/users_alt/c%20dimascio' },
    respond: { body: { id: 'c dimascio' } },
    expect: { status: 200, validated: { path: { id: 'c dimascio' } } },
  },
  {
    id: 'routing/path-param-simple-array',
    from: from('should handle path parameter with style=simple'),
    spec,
    options,
    request: { method: 'GET', url: '/v1/multi_users/aa,bb,cc' },
    respond: { body: { ids: ['aa', 'bb', 'cc'] } },
    expect: { status: 200, validated: { path: { ids: ['aa', 'bb', 'cc'] } } },
  },
  {
    id: 'routing/path-param-after-literal-colon',
    from: from("should handle :'s in path parameters"),
    spec,
    options,
    request: { method: 'GET', url: '/v1/user_lookup:carmine' },
    respond: { body: { id: 'carmine' } },
    expect: { status: 200, validated: { path: { name: 'carmine' } } },
  },
  {
    id: 'routing/path-param-malformed-percent-encoding',
    from: from('should url decode path parameters (type level)'),
    spec,
    options,
    request: { method: 'GET', url: '/v1/users/c%E0%A4%A' },
    expect: { status: 400, issues: [{ in: 'path', path: '', code: 'malformed_uri' }] },
  },
];
