import type { Case } from '../types.ts';

const order = 'eov/resources/path.order.yaml';
const orderFrom = (title: string): string =>
  `path.order.spec.ts › express-openapi-validator › ${title}`;

const sorted = 'routing/precedence.yaml';
const sortFrom = (title: string): string => `paths.sort.spec.ts › url sorter › ${title}`;
const leafs = sortFrom('should sort dynamic leafs after static leafs');
const inner = sortFrom('should sort dynamic inner paths after static inner paths');

export const precedenceCases: readonly Case[] = [
  {
    id: 'routing/template-matches-value',
    from: orderFrom('should match on users test'),
    spec: order,
    request: { method: 'GET', url: '/v1/users/test' },
    expect: { status: 200, route: '/v1/users/{id}', validated: { path: { id: 'test' } } },
  },
  {
    id: 'routing/literal-path-before-template',
    from: orderFrom('static routes should be matched before dynamic routes'),
    spec: order,
    request: { method: 'POST', url: '/v1/users/jimmy', json: { id: 'some_id', name: 'sally' } },
    expect: {
      status: 200,
      route: '/v1/users/jimmy',
      validated: { body: { id: 'some_id', name: 'sally' } },
    },
  },
  {
    id: 'routing/literal-last-segment-before-template',
    from: leafs,
    spec: sorted,
    request: { method: 'GET', url: '/my/path' },
    expect: { status: 200, route: '/my/path' },
  },
  {
    id: 'routing/template-last-segment-matches-other-values',
    from: leafs,
    spec: sorted,
    request: { method: 'GET', url: '/my/other' },
    expect: { status: 200, route: '/my/{id}', validated: { path: { id: 'other' } } },
  },
  {
    id: 'routing/literal-inner-segment-before-template',
    from: inner,
    spec: sorted,
    request: { method: 'GET', url: '/my/path/test' },
    expect: { status: 200, route: '/my/path/test' },
  },
  {
    id: 'routing/template-inner-segment-matches-other-values',
    from: inner,
    spec: sorted,
    request: { method: 'GET', url: '/my/other/test' },
    expect: { status: 200, route: '/my/{id}/test', validated: { path: { id: 'other' } } },
  },
  {
    id: 'routing/literal-segment-after-template-before-template',
    from: inner,
    spec: sorted,
    request: { method: 'GET', url: '/a/x/c/d' },
    expect: { status: 200, route: '/a/{b}/c/d', validated: { path: { b: 'x' } } },
  },
  {
    id: 'routing/template-segment-after-template-matches-other-values',
    from: inner,
    spec: sorted,
    request: { method: 'GET', url: '/a/x/c/y' },
    expect: { status: 200, route: '/a/{b}/c/{d}', validated: { path: { b: 'x', d: 'y' } } },
  },
];
