import { expressRunners, type Case } from './types.ts';

const documents: readonly Case[] = [
  {
    id: 'documents.immutable-input',
    from: '535.spec.ts › #535 - calling `middleware()` multiple times › does not mutate the API specification',
    spec: 'eov/inline/535.yaml',
    options: { validateRequests: true },
    request: { method: 'GET', url: '/ping/GNU%20Sir%20Terry' },
    expect: { status: 200, validated: { path: { value: 'GNU Sir Terry' } } },
    express: { objectSpec: true },
    runners: expressRunners,
  },
  {
    id: 'documents.multi-response-v1',
    from: '881.spec.ts › multi-spec › create campaign should return 200',
    spec: 'eov/api.v2.yaml',
    options: { validateRequests: { collectAllIssues: true }, validateResponses: true },
    request: { method: 'GET', url: '/v1/pets' },
    expect: {
      status: 400,
      issues: [
        { in: 'query', path: '/type', code: 'required' },
        { in: 'query', path: '/limit', code: 'required' },
      ],
    },
    express: {
      gateway: {
        spec: 'eov/api.v1.yaml',
        options: { validateRequests: { collectAllIssues: true }, validateResponses: true },
        urlPrefix: '',
      },
    },
    runners: expressRunners,
  },
  {
    id: 'documents.multi-response-v2',
    from: '881.spec.ts › multi-spec › create campaign should return 200 (2)',
    spec: 'eov/api.v2.yaml',
    options: { validateRequests: { collectAllIssues: true }, validateResponses: true },
    request: { method: 'GET', url: '/v2/pets' },
    expect: { status: 400, issues: [{ in: 'query', path: '/pet_type', code: 'required' }] },
    express: {
      gateway: {
        spec: 'eov/api.v1.yaml',
        options: { validateRequests: { collectAllIssues: true }, validateResponses: true },
        urlPrefix: '',
      },
    },
    runners: expressRunners,
  },
  {
    id: 'documents.escaped-ref-register',
    from: 'escaped.characters.in.ref.path.spec.ts › when escaped characters are in path › should be able to use an endpoint with some nested paths $ref ',
    spec: 'eov/resources/escaped.characters.in.path.yaml',
    request: {
      method: 'POST',
      url: '/v1/auth/register',
      json: { email: 'jy95@perdu.com', password: '123456', fullName: 'Eric Cartman' },
    },
    expect: {
      status: 200,
      validated: {
        body: { email: 'jy95@perdu.com', password: '123456', fullName: 'Eric Cartman' },
      },
    },
    respond: { status: 200 },
  },
  {
    id: 'documents.escaped-ref-login',
    from: 'escaped.characters.in.ref.path.spec.ts › when escaped characters are in path › should be able to use an endpoint with some nested paths $ref 2',
    spec: 'eov/resources/escaped.characters.in.path.yaml',
    request: {
      method: 'POST',
      url: '/v1/auth/login',
      json: { email: 'jy95@perdu.com', password: '123456' },
    },
    expect: {
      status: 200,
      validated: { body: { email: 'jy95@perdu.com', password: '123456' } },
      body: { token: 'SOME_JWT_TOKEN', user: { fullName: 'Eric Cartman', role: 'admin' } },
    },
    respond: {
      body: { token: 'SOME_JWT_TOKEN', user: { fullName: 'Eric Cartman', role: 'admin' } },
    },
  },
  {
    id: 'documents.invalid-spec',
    startupError: 'invalid_document',
    from: 'invalid.apispec.spec.ts › invalid api spec › should propagate spec errors when validateApiSpec is true',
    spec: 'eov/inline/invalid.apispec.yaml',
    request: { method: 'GET', url: '/dev/hello/echo' },
    expect: { status: 500 },
  },
  {
    id: 'documents.invalid-unchecked-spec',
    startupError: 'invalid_document',
    from: 'invalid.apispec.spec.ts › invalid api spec › should fail gracefully when validateApiSpec is false',
    spec: 'eov/inline/invalid.apispec.yaml',
    options: { validateSpec: false },
    request: { method: 'GET', url: '/dev/hello/echo' },
    expect: { status: 500 },
    express: { loadFailure: true },
    runners: expressRunners,
  },
  {
    id: 'documents.multi-v1',
    from: 'multi.spec.spec.ts › multi-spec › create campaign should return 200',
    spec: 'eov/api.v2.yaml',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'GET', url: '/v1/pets' },
    expect: {
      status: 400,
      issues: [
        { in: 'query', path: '/type', code: 'required' },
        { in: 'query', path: '/limit', code: 'required' },
      ],
    },
    express: {
      gateway: {
        spec: 'eov/api.v1.yaml',
        options: { validateRequests: { collectAllIssues: true }, validateResponses: false },
        urlPrefix: '',
      },
    },
    runners: expressRunners,
  },
  {
    id: 'documents.multi-v2',
    from: 'multi.spec.spec.ts › multi-spec › create campaign should return 200 (2)',
    spec: 'eov/api.v2.yaml',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'GET', url: '/v2/pets' },
    expect: { status: 400, issues: [{ in: 'query', path: '/pet_type', code: 'required' }] },
    express: {
      gateway: {
        spec: 'eov/api.v1.yaml',
        options: { validateRequests: { collectAllIssues: true }, validateResponses: false },
        urlPrefix: '',
      },
    },
    runners: expressRunners,
  },
  {
    id: 'documents.no-components',
    from: 'no.components.spec.ts › no components › should pass if /components is not present',
    spec: 'eov/inline/no.components.yaml',
    options: { validateResponses: true },
    request: { method: 'GET', url: '/v1/ping' },
    expect: { status: 200, body: { success: true } },
    respond: { body: { success: true } },
  },
  {
    id: 'documents.path-items',
    from: 'openapi_3.1/components_path_items.spec.ts › component path item support - OpenAPI 3.1 › should support path item on components',
    spec: 'eov/openapi_3.1/resources/components_path_items.yaml',
    options: { validateRequests: true, validateResponses: true },
    request: { method: 'GET', url: '/v1/entity' },
    expect: {
      status: 500,
      issues: [{ in: 'response', path: '', code: 'required' }],
      route: '/v1/entity',
    },
    differs: {
      reason: 'The core requires declared content even when EOV skips an empty response.',
      eov: { status: 200, route: '/v1/entity' },
    },
  },
  {
    id: 'documents.components-only',
    from: 'openapi_3.1/components.spec.ts › components support - OpenAPI 3.1 › should support an API that only has components defined, but provides no routes',
    spec: 'eov/openapi_3.1/resources/components.yaml',
    options: { validateRequests: true },
    request: { method: 'GET', url: '/v1/components' },
    expect: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
  },
  {
    id: 'documents.info-summary',
    from: 'openapi_3.1/info_summary.spec.ts › summary support - OpenAPI 3.1 › should support an API that has an info with a summary defined',
    spec: 'eov/openapi_3.1/resources/info_summary.yaml',
    options: { validateRequests: true },
    request: { method: 'GET', url: '/v1/webhook' },
    expect: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
  },
  {
    id: 'documents.license-identifier',
    from: 'openapi_3.1/license_identifier.spec.ts › identifier support - OpenAPI 3.1 › should support an API that has an info with a summary defined',
    spec: 'eov/openapi_3.1/resources/license_identifier.yaml',
    options: { validateRequests: true },
    request: { method: 'GET', url: '/v1/webhook' },
    expect: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
  },
  {
    id: 'documents.no-responses',
    from: 'openapi_3.1/path_no_response.spec.ts › operation object without response - OpenAPI 3.1 › should support endpoint with defined operation object without response',
    spec: 'eov/openapi_3.1/resources/path_no_response.yaml',
    options: { validateRequests: true, validateResponses: true },
    request: { method: 'GET', url: '/v1' },
    expect: { status: 500, issues: [{ in: 'response', path: '', code: 'no_response_schema' }] },
    differs: {
      reason: 'The core checks undeclared statuses even when EOV skips an empty response.',
      eov: { status: 200 },
    },
  },
  {
    id: 'documents.webhooks-only',
    from: 'openapi_3.1/webhook.spec.ts › webhook support - OpenAPI 3.1 › should support an API that only has webhooks defined, but provides no routes',
    spec: 'eov/openapi_3.1/resources/webhook.yaml',
    options: { validateRequests: true },
    request: { method: 'GET', url: '/v1/webhook' },
    expect: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
  },
  {
    id: 'documents.missing-spec',
    startupError: 'read_failed',
    from: 'missing.spec.ts › express-openapi-validator › should propagate missing spec to err handler',
    spec: 'eov/resources/does-not-exist.yaml',
    request: { method: 'GET', url: '/test' },
    expect: { status: 500 },
    express: { loadFailure: true },
    runners: expressRunners,
  },
];

const petStore: readonly Omit<Case, 'spec'>[] = [
  {
    id: 'documents.missing-query',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should throw 400 on missing required query parameter',
    options: { validateRequests: { collectAllIssues: true } },
    request: { headers: { accept: 'application/json' }, method: 'GET', url: '/v1/pets' },
    expect: {
      status: 400,
      issues: [
        { in: 'query', path: '/limit', code: 'required' },
        { in: 'query', path: '/test', code: 'required' },
      ],
    },
  },
  {
    id: 'documents.valid-query',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should respond with json on proper get call',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { accept: 'application/json' },
      method: 'GET',
      url: '/v1/pets?test=one&limit=10',
    },
    expect: { status: 200, validated: { query: { test: 'one', limit: 10 } } },
  },
  {
    id: 'documents.unknown-query',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should return 400 with unknown query parameter',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { accept: 'application/json' },
      method: 'GET',
      url: '/v1/pets?test=one&limit=10&unknown_param=test',
    },
    expect: {
      status: 400,
      issues: [{ in: 'query', path: '/unknown_param', code: 'unknown_parameter' }],
    },
  },
  {
    id: 'documents.query-range',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should return 400 when improper range specified',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { accept: 'application/json' },
      method: 'GET',
      url: '/v1/pets?test=one&limit=2',
    },
    expect: { status: 400, issues: [{ in: 'query', path: '/limit', code: 'minimum' }] },
  },
  {
    id: 'documents.unencoded-json',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should return 400 when non-urlencoded JSON in query param',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { accept: 'application/json' },
      method: 'GET',
      url: '/v1/pets?limit=10&test=one&testJson=%7B%22foo%22:%20%22bar%22%7D',
    },
    expect: {
      status: 400,
      issues: [{ in: 'query', path: '/testJson', code: 'reserved_character' }],
    },
  },
  {
    id: 'documents.encoded-json',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should return 200 when JSON in query param',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { accept: 'application/json' },
      method: 'GET',
      url: '/v1/pets?limit=10&test=one&testJson=%7B%22foo%22%3A%20%22bar%22%7D',
    },
    expect: {
      status: 200,
      validated: { query: { limit: 10, test: 'one', testJson: { foo: 'bar' } } },
    },
  },
  {
    id: 'documents.invalid-json',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should return 400 when improper JSON in query param',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { accept: 'application/json' },
      method: 'GET',
      url: '/v1/pets?limit=10&test=one&testJson%5Bfoo%5D=test',
    },
    expect: { status: 400, issues: [{ in: 'query', path: '/testJson/foo', code: 'enum' }] },
  },
  {
    id: 'documents.reserved-array',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should return 200 when comma separated array in query param - no allow reserved (default)',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { accept: 'application/json' },
      method: 'GET',
      url: '/v1/pets?limit=10&test=one&testArrayNoExplode2=categoryId%3AIN%3A%5B1%2C2%2C3%2C4%2C5%5D,itemId%3AEQ%3A2',
    },
    differs: {
      reason: 'Encoded commas belong to an item. EOV decodes before splitting.',
      eov: {
        status: 200,
        validated: {
          query: {
            limit: 10,
            test: 'one',
            testArrayNoExplode2: ['categoryId:IN:[1', '2', '3', '4', '5]', 'itemId:EQ:2'],
          },
        },
      },
    },
    expect: {
      status: 200,
      validated: {
        query: {
          limit: 10,
          test: 'one',
          testArrayNoExplode2: ['categoryId:IN:[1,2,3,4,5]', 'itemId:EQ:2'],
        },
      },
    },
  },
  {
    id: 'documents.comma-array',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should return 200 when comma separated array in query param',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { accept: 'application/json' },
      method: 'GET',
      url: '/v1/pets?limit=10&test=one&testArrayNoExplode=foo%2Cbar%2Cbaz',
    },
    differs: {
      reason: 'Encoded commas belong to an item. EOV decodes before splitting.',
      eov: {
        status: 200,
        validated: { query: { limit: 10, test: 'one', testArrayNoExplode: ['foo', 'bar', 'baz'] } },
      },
    },
    expect: { status: 400, issues: [{ in: 'query', path: '/testArrayNoExplode/0', code: 'enum' }] },
  },
  {
    id: 'documents.exploded-comma',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should return 400 when comma separated array in query param is not url encoded and explode is set to true',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { accept: 'application/json' },
      method: 'GET',
      url: '/v1/pets?limit=10&test=one&testArrayExplode=foo%2Cbar%2Cbaz',
    },
    expect: { status: 400, issues: [{ in: 'query', path: '/testArrayExplode/0', code: 'enum' }] },
  },
  {
    id: 'documents.separated-array',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should return 200 when separated array in query param',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { accept: 'application/json' },
      method: 'GET',
      url: '/v1/pets?limit=10&test=one&testArrayNoExplode=foo%2Cbar%2Cbaz',
    },
    differs: {
      reason: 'Encoded commas belong to an item. EOV decodes before splitting.',
      eov: {
        status: 200,
        validated: { query: { limit: 10, test: 'one', testArrayNoExplode: ['foo', 'bar', 'baz'] } },
      },
    },
    expect: { status: 400, issues: [{ in: 'query', path: '/testArrayNoExplode/0', code: 'enum' }] },
  },
  {
    id: 'documents.invalid-separated-array',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should return 400 when improper separated array in query param',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { accept: 'application/json' },
      method: 'GET',
      url: '/v1/pets?limit=10&test=one&testArrayNoExplode=foo%2Cbar%2Ctest',
    },
    differs: {
      reason: 'Encoded commas belong to an item. EOV decodes before splitting.',
      eov: { status: 400, issues: [{ in: 'query', path: '/testArrayNoExplode/2', code: 'enum' }] },
    },
    expect: { status: 400, issues: [{ in: 'query', path: '/testArrayNoExplode/0', code: 'enum' }] },
  },
  {
    id: 'documents.exploded-array',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should return 200 when array explode in query param',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { accept: 'application/json' },
      method: 'GET',
      url: '/v1/pets?limit=10&test=one&testArrayExplode=foo',
    },
    expect: {
      status: 200,
      validated: { query: { limit: 10, test: 'one', testArrayExplode: ['foo'] } },
    },
  },
  {
    id: 'documents.invalid-exploded-array',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets › should return 400 when improper array explode in query param',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { accept: 'application/json' },
      method: 'GET',
      url: '/v1/pets?limit=10&test=one&testArrayExplode=foo&testArrayExplode=bar&testArrayExplode=test',
    },
    expect: { status: 400, issues: [{ in: 'query', path: '/testArrayExplode/2', code: 'enum' }] },
  },
  {
    id: 'documents.missing-body',
    from: 'openapi.spec.ts › express-openapi-validator › POST /pets › should return 400 if required body is missing',
    options: { validateRequests: { collectAllIssues: true } },
    request: { headers: { 'content-type': 'application/json' }, method: 'POST', url: '/v1/pets' },
    expect: { status: 400, issues: [{ in: 'body', path: '/name', code: 'required' }] },
  },
  {
    id: 'documents.missing-name',
    from: 'openapi.spec.ts › express-openapi-validator › POST /pets › should return 400 if required "name" property is missing',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'POST', url: '/v1/pets', json: {} },
    expect: { status: 400, issues: [{ in: 'body', path: '/name', code: 'required' }] },
  },
  {
    id: 'documents.valid-post',
    from: 'openapi.spec.ts › express-openapi-validator › POST /pets › should return 200 when post props are met',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'POST', url: '/v1/pets', json: { name: 'test' } },
    expect: { status: 200, validated: { body: { name: 'test' } } },
  },
  {
    id: 'documents.outside-base-path',
    from: 'openapi.spec.ts › express-openapi-validator › when a route defined either in express or openapi, but not both › should not validate a route defined in express, but not under an openapi basepath',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'GET', url: '/not_under_an_openapi_basepath' },
    expect: { status: 200 },
  },
  {
    id: 'documents.missing-handler-invalid',
    from: 'openapi.spec.ts › express-openapi-validator › when a route defined either in express or openapi, but not both › should return 400 if route is defined in openapi but not express and is called with invalid parameters',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'GET', url: '/v1/route_not_defined_within_express' },
    expect: { status: 400, issues: [{ in: 'query', path: '/name', code: 'required' }] },
  },
  {
    id: 'documents.missing-handler-valid',
    from: 'openapi.spec.ts › express-openapi-validator › when a route defined either in express or openapi, but not both › should return 404 if route is defined in swagger but not express',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'GET', url: '/v1/route_not_defined_within_express?name=test' },
    expect: { status: 404, validated: { query: { name: 'test' } } },
    express: { fallThrough: true },
    runners: expressRunners,
  },
  {
    id: 'documents.undocumented-router',
    from: 'openapi.spec.ts › express-openapi-validator › when a route defined either in express or openapi, but not both › should throw 404 on a route defined in express, but not documented in the openapi spec',
    options: { validateRequests: { collectAllIssues: true } },
    request: { headers: { accept: 'application/json' }, method: 'GET', url: '/v1/router_1/10' },
    expect: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
  },
  {
    id: 'documents.missing-handler-method',
    from: 'openapi.spec.ts › express-openapi-validator › when a route defined either in express or openapi, but not both › should return 405 if route is defined in swagger but not express and the method is invalid',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'POST', url: '/v1/route_not_defined_within_express' },
    expect: { status: 405, issues: [{ in: 'method', path: '', code: 'method_not_allowed' }] },
  },
  {
    id: 'documents.unknown-route',
    from: 'openapi.spec.ts › express-openapi-validator › when a route defined either in express or openapi, but not both › should return 404 for route not defined in openapi or express',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'POST', url: '/v1/unknown_route', json: { name: 'test' } },
    expect: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
  },
  {
    id: 'documents.undocumented-handler',
    from: 'openapi.spec.ts › express-openapi-validator › when a route defined either in express or openapi, but not both › should return 404 for a route defined in express, but not documented in openapi',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      method: 'POST',
      url: '/v1/route_defined_in_express_not_openapi',
      json: { name: 'test' },
    },
    expect: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
  },
  {
    id: 'documents.unsupported-type',
    from: 'openapi.spec.ts › express-openapi-validator › when a route defined either in express or openapi, but not both › should return 415 when media type is not supported',
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      headers: { 'content-type': 'application/xml' },
      method: 'POST',
      url: '/v1/pets',
      body: '<xml>stuff</xml>',
    },
    expect: {
      status: 415,
      issues: [{ in: 'header', path: '/content-type', code: 'unsupported_media_type' }],
    },
  },
  {
    id: 'documents.wrong-method',
    from: 'openapi.spec.ts › express-openapi-validator › when a route defined either in express or openapi, but not both › should return 405 when method is not allows',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'PATCH', url: '/v1/pets', json: { name: 'test' } },
    expect: { status: 405, issues: [{ in: 'method', path: '', code: 'method_not_allowed' }] },
  },
  {
    id: 'documents.invalid-path-id',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets/:id › should return 400 when path param should be int, but instead is string',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'GET', url: '/v1/pets/my_id' },
    expect: { status: 400, issues: [{ in: 'path', path: '/id', code: 'type' }] },
  },
  {
    id: 'documents.invalid-enum',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets/:id › should return 400 an invalid enum value is given',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'GET', url: '/v1/pets?limit=10&test=one&testArrayNoExplode=unknown_value' },
    expect: { status: 400, issues: [{ in: 'query', path: '/testArrayNoExplode/0', code: 'enum' }] },
  },
  {
    id: 'documents.multiple-path-parameters',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets/:id › should handle multiple path params with coereion',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'GET', url: '/v1/pets/10/attributes/12' },
    expect: { status: 200, validated: { path: { id: 10, attribute_id: 12 } } },
  },
  {
    id: 'documents.numeric-id',
    from: 'openapi.spec.ts › express-openapi-validator › GET ${basePath}/pets/:id › should return 200 and get the id from the response',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'GET', url: '/v1/pets/10' },
    expect: { status: 200, validated: { path: { id: 10 } } },
  },
];

// Upstream runs the pet store suite with a YAML path and a bundled JSON object.
export const documentsCases: readonly Case[] = [
  ...documents,
  ...petStore.flatMap(petStoreVariants),
];

function petStoreVariants(testCase: Omit<Case, 'spec'>): Case[] {
  return [
    { ...testCase, spec: 'eov/resources/openapi.yaml', requires: 'componentMapInheritance' },
    {
      ...testCase,
      id: testCase.id.replace('documents.', 'documents.object.'),
      spec: 'eov/resources/openapi.json',
      express: { ...testCase.express, objectSpec: true },
      runners: expressRunners,
    },
  ];
}
