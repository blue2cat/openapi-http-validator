import { expressRunners, type Case, type ExpressSetup } from '../types.ts';

const urlFrom = (useRequestUrl: boolean, title: string): string =>
  `user-request-url.router.spec.ts › when useRequestUrl is set to "${String(useRequestUrl)}" on the child router › ${title}`;
const child = 'eov/inline/user-request-url.router.child.yaml';
const gateway: ExpressSetup['gateway'] = {
  spec: 'eov/inline/user-request-url.router.gateway.yaml',
  options: { validateResponses: true },
  urlPrefix: '/internal',
};
const pet = {
  id: 'f627f309-cae3-46d2-84f7-d03856c84b02',
  name: 'Mr Sparky',
  tag: "Ain't nobody tags me",
};

export const expressRoutingCases: readonly Case[] = [
  {
    id: 'routing/express-nested-routers-validate-responses',
    from: 'nested.routes.spec.ts › express-openapi-validator › should fail, because response does not satisfy schema',
    spec: 'eov/resources/nested.routes.yaml',
    options: { validateRequests: true, validateResponses: true },
    request: { method: 'GET', url: '/v1/api-path/pets?qparam=test' },
    respond: { body: [{ name: 'test', tag: 'tag' }] },
    expect: { status: 500, issues: [{ in: 'response', path: '/0/id', code: 'required' }] },
    runners: expressRunners,
    express: { handlerAt: ['/v1', '/api-path', '/pets'] },
  },
  {
    id: 'routing/express-validator-in-router',
    from: 'router.spec.ts › security.defaults › should return 404 for undocumented route when using Router',
    spec: 'eov/inline/router.yaml',
    request: { method: 'GET', url: '/api/notDefined' },
    expect: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
    runners: expressRunners,
    express: { mount: '/api' },
  },
  {
    id: 'routing/express-gateway-validates-original-url',
    from: urlFrom(true, 'should apply parent app schema to requests'),
    spec: child,
    options: { validateResponses: true },
    request: { method: 'GET', url: '/api/pets/1' },
    expect: { status: 400, issues: [{ in: 'path', path: '/petId', code: 'minLength' }] },
    runners: expressRunners,
    express: { gateway, useRequestUrl: true },
  },
  {
    id: 'routing/express-use-request-url-validates-rewritten-url',
    from: urlFrom(true, 'should apply child router schema to requests'),
    spec: child,
    options: { validateResponses: true },
    request: { method: 'GET', url: '/api/pets/not-uuid' },
    expect: { status: 400, issues: [{ in: 'path', path: '/petId', code: 'format' }] },
    runners: expressRunners,
    express: { gateway, useRequestUrl: true },
  },
  {
    id: 'routing/express-use-request-url-passes-valid-request',
    from: urlFrom(true, 'should return a reponse if request is valid'),
    spec: child,
    options: { validateResponses: true },
    request: { method: 'GET', url: `/api/pets/${pet.id}` },
    respond: { body: pet },
    expect: { status: 200, route: '/internal/api/pets/{petId}', body: pet },
    runners: expressRunners,
    express: { gateway, useRequestUrl: true },
  },
  {
    id: 'routing/express-original-url-misses-rewritten-path',
    from: urlFrom(false, 'should throw not found'),
    spec: child,
    options: { validateResponses: true },
    request: { method: 'GET', url: '/api/pets/valid-pet-id' },
    expect: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
    runners: expressRunners,
    express: { gateway, useRequestUrl: false },
  },
];
