import type { Case, ExpectedIssue } from '../types.ts';

const from = (title: string): string => `servers.spec.ts › express-openapi-validator › ${title}`;
const missingId: ExpectedIssue[] = [{ in: 'query', path: '/id', code: 'required' }];

export const serverCases: readonly Case[] = [
  {
    id: 'routing/server-variables-as-segments',
    from: from('should validate server path with version variable, v2 and petstore'),
    spec: 'eov/resources/servers.1.yaml',
    request: { method: 'GET', url: '/api/v1/petstore/ping' },
    expect: { status: 400, issues: missingId },
  },
  {
    id: 'routing/server-variables-as-segments-other-values',
    from: from('should validate server path with version variable, v2 and storeofpets'),
    spec: 'eov/resources/servers.1.yaml',
    request: { method: 'GET', url: '/api/v2/storeofpets/ping', json: {} },
    expect: { status: 400, issues: missingId },
  },
  {
    id: 'routing/server-variable-segment-outside-enum-unmanaged',
    from: from(
      'should skip validation of api path with invalid enum value v3, and valid value petstore',
    ),
    spec: 'eov/resources/servers.1.yaml',
    request: { method: 'GET', url: '/api/v3/petstore/ping', json: {} },
    expect: { status: 200 },
  },
  {
    id: 'routing/server-variables-in-one-segment',
    from: from('should validate server path with version variables, v2 and petstore'),
    spec: 'eov/resources/servers.2.yaml',
    request: { method: 'GET', url: '/api/v1:petstore/ping' },
    expect: { status: 400, issues: missingId },
  },
  {
    id: 'routing/server-variables-in-one-segment-other-values',
    from: from('should validate server path with version variables, v2 and storeofpets'),
    spec: 'eov/resources/servers.2.yaml',
    request: { method: 'GET', url: '/api/v2:storeofpets/ping', json: {} },
    expect: { status: 400, issues: missingId },
  },
  {
    id: 'routing/server-variable-in-one-segment-outside-enum-unmanaged',
    from: from(
      'should skip validation of api path with invalid variable value, v2, and valid variable petstore',
    ),
    spec: 'eov/resources/servers.2.yaml',
    request: { method: 'GET', url: '/api/v3:petstore/ping', json: {} },
    expect: { status: 200 },
  },
  {
    id: 'routing/no-servers-means-root-base-path',
    from: 'empty.servers.spec.ts › empty servers › should throw 400 if servers are empty and request is malformed',
    spec: 'eov/resources/empty.servers.yaml',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'GET', url: '/pets' },
    expect: {
      status: 400,
      issues: [
        { in: 'query', path: '/type', code: 'required' },
        { in: 'query', path: '/limit', code: 'required' },
      ],
    },
  },
  {
    id: 'routing/server-variable-without-default-fails-requests',
    startupError: 'invalid_document',
    from: 'openapi_3.1/server_variable.spec.ts › server variable - OpenAPI 3.1 › returns 500 when server variable has no default property',
    spec: 'eov/openapi_3.1/resources/server_variable_no_default.yaml',
    options: { validateRequests: true, validateResponses: true },
    request: { method: 'GET', url: '/v1' },
    expect: { status: 500 },
  },
];
