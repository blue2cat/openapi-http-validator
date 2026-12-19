import type { ValidatorOptions } from '../../../src/index.ts';
import type { Case } from '../types.ts';

const spec = 'eov/resources/ignore.paths.yaml';
const accept = { accept: 'application/json' };
const expressRunners = ['eov-express4', 'eov-express5'] as const;

const variants: readonly { name: string; describe: string; options: ValidatorOptions }[] = [
  { name: 'regexp', describe: 'ignorePaths as RegExp', options: { ignorePaths: /.*\/hippies$/ } },
  {
    name: 'function',
    describe: 'ignorePaths as Function',
    options: { ignorePaths: (path) => path.endsWith('/hippies') },
  },
];

export const ignorePathCases: readonly Case[] = variants.flatMap(
  ({ name, describe, options }): Case[] => {
    const from = (title: string): string => `ignore.paths.spec.ts › ${describe} › ${title}`;
    const within = (title: string): string => from(`GET \${basePath}/pets/:id › ${title}`);
    return [
      {
        id: `routing/ignore-paths-${name}-skips-validation`,
        from: from('should ignore path and return 200, rather than validate'),
        spec,
        options,
        request: { method: 'GET', url: '/v1/hippies?test=one&limit=2', headers: accept },
        expect: { status: 200 },
      },
      {
        id: `routing/ignore-paths-${name}-skips-method-check`,
        from: from('should ignore path and return 200, rather than validate (2)'),
        spec,
        options,
        request: { method: 'POST', url: '/v1/hippies?test&test=one&limit=2', headers: accept },
        expect: { status: 200 },
      },
      {
        id: `routing/ignore-paths-${name}-sees-whole-path`,
        from: from('should not ignore path and return 404'),
        spec,
        options,
        request: { method: 'GET', url: '/v1/hippies/1?test=one&limit=2', headers: accept },
        expect: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
      },
      {
        id: `routing/ignore-paths-${name}-validates-path-params`,
        from: within('should validate a path within the base path that is not ignored'),
        spec,
        options,
        request: { method: 'GET', url: '/v1/pets/my_id' },
        expect: { status: 400, issues: [{ in: 'path', path: '/id', code: 'type' }] },
      },
      {
        id: `routing/ignore-paths-${name}-validates-query`,
        from: within(
          'should validate a route defined in openapi but not express with invalid params',
        ),
        spec,
        options,
        request: { method: 'GET', url: '/v1/route_defined_in_openapi_only' },
        expect: { status: 400, issues: [{ in: 'query', path: '/id', code: 'required' }] },
      },
      {
        id: `routing/ignore-paths-${name}-unhandled-valid-request`,
        from: within(
          'should return 404 if route is defined in openapi but not express and params are valid',
        ),
        spec,
        options,
        request: { method: 'GET', url: '/v1/route_defined_in_openapi_only?id=123' },
        expect: { status: 404 },
        runners: expressRunners,
        express: { handlerAt: ['/v1/pets/:id'] },
      },
    ];
  },
);
