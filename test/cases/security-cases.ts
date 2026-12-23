import type { SecurityHandler } from '../../src/index.ts';
import type { Case } from './types.ts';

const accept: SecurityHandler = ({ scheme, scopes, name }) => {
  switch (name) {
    case 'apiKey':
    case 'ApiKeyAuth':
      return (
        scheme.type === 'apiKey' &&
        scheme.in === 'header' &&
        scheme.name === (name === 'apiKey' ? 'x-api-key' : 'X-API-Key') &&
        scopes.length === 0
      );
    case 'OAuth2':
      return (
        scheme.type === 'oauth2' && Boolean(scheme.flows) && scopes.join(',') === 'scope1,scope2'
      );
    case 'OpenID':
      return (
        scheme.type === 'openIdConnect' &&
        Boolean(scheme.openIdConnectUrl) &&
        scopes.join(',') === 'scope1,scope2'
      );
    default:
      return (
        scheme.type === 'http' &&
        scheme.scheme === (name === 'BasicAuth' ? 'basic' : 'bearer') &&
        scopes.length === 0
      );
  }
};
const forbidden: SecurityHandler = () => {
  throw Object.assign(new Error('denied'), { status: 403 });
};
const reject: SecurityHandler = () => {
  throw new Error('invalid credentials');
};
const key: SecurityHandler = (input) =>
  new URLSearchParams(input.request.query).get('key') === 'ok' || forbidden(input);

// The shared fixture uses all seven schemes. Unrelated operations must
// have handlers at startup, even when a case exercises only one scheme.
const deny: SecurityHandler = () => false;
const unusedHandlers = {
  ApiKeyAuth: deny,
  BasicAuth: deny,
  BearerAuth: deny,
  CookieAuth: deny,
  OAuth2: deny,
  OpenID: deny,
  testKey: deny,
};

const unauthorized = {
  status: 401,
  issues: [{ in: 'header', path: '/authorization', code: 'unauthorized' }],
} as const;
const authorizationPointer = {
  reason: 'The core identifies the Authorization header. EOV reports the whole header collection.',
  eov: { status: 401, issues: [{ in: 'header', path: '', code: 'unauthorized' }] },
} as const;
export const securityCases: readonly Case[] = [
  {
    id: 'security.search-key',
    from: 'openapi_3.1/xquik_search_security.spec.ts › Xquik search security - OpenAPI 3.1 › should validate the api key search operation',
    spec: 'eov/openapi_3.1/resources/xquik_search_security.yaml',
    options: {
      validateRequests: true,
      validateResponses: true,
      validateSecurity: { handlers: { apiKey: accept, oauthBearer: deny } },
    },
    request: {
      headers: { 'x-api-key': 'test-key' },
      method: 'GET',
      url: '/api/v1/x/tweets/search?q=openapi&limit=20',
    },
    expect: {
      status: 500,
      issues: [{ in: 'response', path: '', code: 'required' }],
      validated: { query: { q: 'openapi', limit: 20 } },
    },
    differs: {
      reason: 'The core requires declared content even when EOV skips an empty response.',
      eov: { status: 200, validated: { query: { q: 'openapi', limit: 20 } } },
    },
  },
  {
    id: 'security.public',
    from: 'security.defaults.spec.ts › security.defaults › should return 200 if no security',
    spec: 'eov/resources/security.yaml',
    request: { method: 'GET', url: '/v1/no_security' },
    expect: { status: 200, route: '/v1/no_security' },
  },
  {
    id: 'security.basic-required',
    from: 'security.defaults.spec.ts › security.defaults › should skip validation, even if auth header is missing for basic auth',
    spec: 'eov/resources/security.yaml',
    request: { method: 'GET', url: '/v1/basic' },
    expect: unauthorized,
    differs: authorizationPointer,
  },
  {
    id: 'security.bearer-required',
    from: 'security.defaults.spec.ts › security.defaults › should skip security validation, even if auth header is missing for bearer auth',
    spec: 'eov/resources/security.yaml',
    request: { method: 'GET', url: '/v1/bearer' },
    expect: unauthorized,
    differs: authorizationPointer,
  },
  {
    id: 'security.cookie-required',
    from: 'security.defaults.spec.ts › security.defaults › should return 401 if cookie auth property is missing',
    spec: 'eov/resources/security.yaml',
    request: { method: 'GET', url: '/v1/cookie_auth' },
    expect: { status: 401, issues: [{ in: 'cookie', path: '/JSESSIONID', code: 'unauthorized' }] },
  },
  {
    id: 'security.combined-credentials',
    from: 'security.defaults.spec.ts › security.defaults › Should return 200 WHEN one of multiple security rules is met GIVEN a request with apiKey and bearer token',
    spec: 'eov/resources/security.yaml',
    request: {
      headers: { Authorization: 'Bearer rawww', 'X-API-Key': 'hello world' },
      method: 'GET',
      url: '/v1/multi_auth',
    },
    expect: { status: 200, route: '/v1/multi_auth' },
  },
  {
    id: 'security.cookie-and-basic',
    from: 'security.defaults.spec.ts › security.defaults › Should return 200 WHEN one of multiple security rules is met GIVEN a request with cookie and basic auth',
    spec: 'eov/resources/security.yaml',
    request: {
      headers: { Authorization: 'Basic ZGVtbzpwQDU1dzByZA==', Cookie: 'JSESSIONID=dwdwdwdwd' },
      method: 'GET',
      url: '/v1/multi_auth',
    },
    expect: { status: 200, route: '/v1/multi_auth' },
  },
  {
    id: 'security.cookie-alone',
    from: 'security.defaults.spec.ts › security.defaults › Should return 401 WHEN none of multiple security rules is met GIVEN a request with only cookie auth',
    spec: 'eov/resources/security.yaml',
    request: { headers: { Cookie: 'JSESSIONID=dwdwdwdwd' }, method: 'GET', url: '/v1/multi_auth' },
    expect: { status: 401, issues: [{ in: 'header', path: '/x-api-key', code: 'unauthorized' }] },
  },
  {
    id: 'security.disabled-public',
    from: 'security.disabled.spec.ts › security.disabled › should return 200 if no security',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: false },
    request: { method: 'GET', url: '/v1/no_security' },
    expect: { status: 200, route: '/v1/no_security' },
  },
  {
    id: 'security.disabled-basic',
    from: 'security.disabled.spec.ts › security.disabled › should skip validation, even if auth header is missing for basic auth',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: false },
    request: { method: 'GET', url: '/v1/basic' },
    expect: { status: 200, route: '/v1/basic' },
  },
  {
    id: 'security.disabled-bearer',
    from: 'security.disabled.spec.ts › security.disabled › should skip security validation, even if auth header is missing for bearer auth',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: false },
    request: { method: 'GET', url: '/v1/bearer' },
    expect: { status: 200, route: '/v1/bearer' },
  },
  {
    id: 'security.handlers-public',
    from: 'security.handlers.spec.ts › security.handlers › should return 200 if no security',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: unusedHandlers } },
    request: { method: 'GET', url: '/v1/no_security' },
    expect: { status: 200, route: '/v1/no_security' },
  },
  {
    id: 'security.query-key',
    from: 'security.handlers.spec.ts › security.handlers › should return 200 if test_key handler returns true',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, testKey: key } } },
    request: { method: 'GET', url: '/v1/test_key?key=ok' },
    expect: { status: 200, validated: { query: { key: 'ok' } } },
  },
  {
    id: 'security.query-forbidden',
    from: 'security.handlers.spec.ts › security.handlers › should return 403 if test_key handler throws exception',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, testKey: key } } },
    request: { method: 'GET', url: '/v1/test_key?key=wrong' },
    expect: { status: 403, issues: [{ in: 'query', path: '/key', code: 'forbidden' }] },
  },
  {
    id: 'security.handler-throws',
    unsupported: 'throwing-security-handler',
    from: 'security.handlers.spec.ts › security.handlers › should return 401 if apikey handler throws exception',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, ApiKeyAuth: reject } } },
    request: { headers: { 'x-api-key': 'test' }, method: 'GET', url: '/v1/api_key' },
    expect: { status: 401, issues: [{ in: 'header', path: '/x-api-key', code: 'unauthorized' }] },
  },
  {
    id: 'security.handler-false',
    from: 'security.handlers.spec.ts › security.handlers › should return 401 if apikey handler returns false',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, ApiKeyAuth: () => false } } },
    request: { headers: { 'x-api-key': 'test' }, method: 'GET', url: '/v1/api_key' },
    expect: { status: 401, issues: [{ in: 'header', path: '/x-api-key', code: 'unauthorized' }] },
  },
  {
    id: 'security.handler-async-false',
    from: 'security.handlers.spec.ts › security.handlers › should return 401 if apikey handler returns Promise with false',
    spec: 'eov/resources/security.yaml',
    options: {
      validateSecurity: {
        handlers: { ...unusedHandlers, ApiKeyAuth: () => Promise.resolve(false) },
      },
    },
    request: { headers: { 'x-api-key': 'test' }, method: 'GET', url: '/v1/api_key' },
    expect: { status: 401, issues: [{ in: 'header', path: '/x-api-key', code: 'unauthorized' }] },
  },
  {
    id: 'security.cookie-async-false',
    from: 'security.handlers.spec.ts › security.handlers › should return 401 if cookie auth handler returns Promise with false',
    spec: 'eov/resources/security.yaml',
    options: {
      validateSecurity: {
        handlers: { ...unusedHandlers, CookieAuth: () => Promise.resolve(false) },
      },
    },
    request: {
      headers: { cookie: 'JSESSIONID=12345667; myApp-other=blah' },
      method: 'GET',
      url: '/v1/cookie_auth',
    },
    expect: { status: 401, issues: [{ in: 'cookie', path: '/JSESSIONID', code: 'unauthorized' }] },
  },
  {
    id: 'security.handler-rejects',
    unsupported: 'throwing-security-handler',
    from: 'security.handlers.spec.ts › security.handlers › should return 401 if apikey handler returns Promise reject with custom message',
    spec: 'eov/resources/security.yaml',
    options: {
      validateSecurity: {
        handlers: { ...unusedHandlers, ApiKeyAuth: () => Promise.reject(new Error('denied')) },
      },
    },
    request: { headers: { 'x-api-key': 'test' }, method: 'GET', url: '/v1/api_key' },
    expect: { status: 401, issues: [{ in: 'header', path: '/x-api-key', code: 'unauthorized' }] },
  },
  {
    id: 'security.missing-key',
    from: 'security.handlers.spec.ts › security.handlers › should return 401 if apikey header is missing',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, ApiKeyAuth: accept } } },
    request: { method: 'GET', url: '/v1/api_key' },
    expect: { status: 401, issues: [{ in: 'header', path: '/x-api-key', code: 'unauthorized' }] },
  },
  {
    id: 'security.valid-key',
    from: 'security.handlers.spec.ts › security.handlers › should return 200 if apikey header exists and handler returns true',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, ApiKeyAuth: accept } } },
    request: { headers: { 'x-api-key': 'test' }, method: 'GET', url: '/v1/api_key' },
    expect: { status: 200, route: '/v1/api_key' },
  },
  {
    id: 'security.unknown-path',
    from: 'security.handlers.spec.ts › security.handlers › should return 404 if apikey header exists and handler returns true but path doesnt exist',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: unusedHandlers } },
    request: {
      headers: { 'x-api-key': 'test' },
      method: 'GET',
      url: '/v1/api_key_but_invalid_path',
    },
    expect: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
  },
  {
    id: 'security.missing-basic',
    from: 'security.handlers.spec.ts › security.handlers › should return 401 if auth header is missing for basic auth',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, BasicAuth: accept } } },
    request: { method: 'GET', url: '/v1/basic' },
    expect: unauthorized,
    differs: authorizationPointer,
  },
  {
    id: 'security.malformed-basic',
    from: 'security.handlers.spec.ts › security.handlers › should return 401 if auth header has malformed basic auth',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, BasicAuth: accept } } },
    request: { headers: { authorization: 'XXXX' }, method: 'GET', url: '/v1/basic' },
    expect: unauthorized,
    differs: authorizationPointer,
  },
  {
    id: 'security.missing-bearer',
    from: 'security.handlers.spec.ts › security.handlers › should return 401 if auth header is missing for bearer auth',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, BearerAuth: accept } } },
    request: { method: 'GET', url: '/v1/bearer' },
    expect: unauthorized,
    differs: authorizationPointer,
  },
  {
    id: 'security.malformed-bearer',
    from: 'security.handlers.spec.ts › security.handlers › should return 401 if auth header has malformed bearer auth',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, BearerAuth: accept } } },
    request: { headers: { authorization: 'XXXX' }, method: 'GET', url: '/v1/bearer' },
    expect: unauthorized,
    differs: authorizationPointer,
  },
  {
    id: 'security.valid-bearer',
    from: 'security.handlers.spec.ts › security.handlers › should return 200 if bearer auth succeeds',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, BearerAuth: accept } } },
    request: { headers: { authorization: 'Bearer XXXX' }, method: 'GET', url: '/v1/bearer' },
    expect: { status: 200, route: '/v1/bearer' },
  },
  {
    id: 'security.oauth-scopes',
    from: 'security.handlers.spec.ts › security.handlers › should return 200 if oauth2 auth succeeds',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, OAuth2: accept } } },
    request: { method: 'GET', url: '/v1/oauth2' },
    expect: unauthorized,
    differs: {
      reason:
        'The core requires a bearer credential before calling the handler. EOV calls the handler without one.',
      eov: { status: 200, route: '/v1/oauth2' },
    },
  },
  {
    id: 'security.oauth-forbidden',
    from: 'security.handlers.spec.ts › security.handlers › should return 403 if oauth2 handler throws 403',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, OAuth2: forbidden } } },
    request: { method: 'GET', url: '/v1/oauth2' },
    expect: unauthorized,
    differs: {
      reason:
        'The core requires a bearer credential before calling the handler. EOV calls the handler without one.',
      eov: { status: 403, issues: [{ in: 'header', path: '', code: 'forbidden' }] },
    },
  },
  {
    id: 'security.openid-scopes',
    from: 'security.handlers.spec.ts › security.handlers › should return 200 if openid auth succeeds',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, OpenID: accept } } },
    request: { method: 'GET', url: '/v1/openid' },
    expect: unauthorized,
    differs: {
      reason:
        'The core requires a bearer credential before calling the handler. EOV calls the handler without one.',
      eov: { status: 200, route: '/v1/openid' },
    },
  },
  {
    id: 'security.missing-handler',
    unsupported: 'missing-security-handler',
    from: 'security.handlers.spec.ts › security.handlers › should return 500 if security handlers are defined, but not for all securities',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: {} } },
    request: { method: 'GET', url: '/v1/openid' },
    expect: { status: 500, issues: [{ in: 'header', path: '', code: 'missing_security_handler' }] },
  },
  {
    id: 'security.anonymous',
    from: 'security.handlers.spec.ts › security.handlers › should return 200 if api_key or anonymous and no api key is supplied',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, ApiKeyAuth: accept } } },
    request: { method: 'GET', url: '/v1/api_key_or_anonymous' },
    expect: { status: 200, route: '/v1/api_key_or_anonymous' },
  },
  {
    id: 'security.attempted-scheme',
    unsupported: 'throwing-security-handler',
    from: 'security.handlers.spec.ts › security.handlers › should return error from attempted security scheme, not first defined scheme',
    spec: 'eov/resources/security.yaml',
    options: {
      validateSecurity: { handlers: { ...unusedHandlers, ApiKeyAuth: reject, BearerAuth: accept } },
    },
    request: { headers: { 'x-api-key': 'wrong-key' }, method: 'GET', url: '/v1/bearer_or_apikey' },
    expect: { status: 401, issues: [{ in: 'header', path: '/x-api-key', code: 'unauthorized' }] },
  },
  {
    id: 'security.optional-key',
    from: 'security.handlers.spec.ts › security.handlers › should return 200 if api_key or anonymous and api key is supplied',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, ApiKeyAuth: accept } } },
    request: { headers: { 'x-api-key': 'XXX' }, method: 'GET', url: '/v1/api_key_or_anonymous' },
    expect: { status: 200, route: '/v1/api_key_or_anonymous' },
  },
  {
    id: 'security.combined-missing-key',
    from: 'security.handlers.spec.ts › when securities declare: (apikey && bearer) || basic › should return 401 if not X-Api-Key is missing',
    spec: 'eov/resources/security.yaml',
    request: {
      headers: { authorization: 'Bearer XXXX' },
      method: 'GET',
      url: '/v1/apikey_and_bearer_or_basic',
    },
    expect: { status: 401, issues: [{ in: 'header', path: '/x-api-key', code: 'unauthorized' }] },
  },
  {
    id: 'security.combined-missing-bearer',
    from: 'security.handlers.spec.ts › when securities declare: (apikey && bearer) || basic › should return 401 if Bearer token is missing',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: true },
    request: {
      headers: { 'x-api-key': 'XXX' },
      method: 'GET',
      url: '/v1/apikey_and_bearer_or_basic',
    },
    expect: unauthorized,
    differs: authorizationPointer,
  },
  {
    id: 'security.combined-valid',
    from: 'security.handlers.spec.ts › when securities declare: (apikey && bearer) || basic › should return 200 when X-Api-Key and Bearer token are present',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: true },
    request: {
      headers: { authorization: 'Bearer XXXX', 'x-api-key': 'XXX' },
      method: 'GET',
      url: '/v1/apikey_and_bearer_or_basic',
    },
    expect: { status: 200, route: '/v1/apikey_and_bearer_or_basic' },
  },
  {
    id: 'security.combined-basic',
    from: 'security.handlers.spec.ts › when securities declare: (apikey && bearer) || basic › should return 200 when Basic auth is present',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: true },
    request: {
      headers: { authorization: 'Basic XXXX' },
      method: 'GET',
      url: '/v1/apikey_and_bearer_or_basic',
    },
    expect: { status: 200, route: '/v1/apikey_and_bearer_or_basic' },
  },
  {
    id: 'security.global-missing',
    from: 'security.top.level.spec.ts › security.top.level › should inherit top level security and return 401 if apikey header is missing',
    spec: 'eov/resources/security.top.level.yaml',
    request: { method: 'GET', url: '/v1/api_key' },
    expect: { status: 401, issues: [{ in: 'header', path: '/x-api-key', code: 'unauthorized' }] },
  },
  {
    id: 'security.global-valid',
    from: 'security.top.level.spec.ts › security.top.level › should return 200 if apikey exists',
    spec: 'eov/resources/security.top.level.yaml',
    request: { headers: { 'x-api-key': 'test' }, method: 'GET', url: '/v1/api_key' },
    expect: { status: 200, route: '/v1/api_key' },
  },
  {
    id: 'security.global-path',
    from: 'security.top.level.spec.ts › security.top.level › should return 404 if apikey exist, but path doesnt exist',
    spec: 'eov/resources/security.top.level.yaml',
    request: { headers: { 'x-api-key': 'test' }, method: 'GET', url: '/v1/api_key_undefined_path' },
    expect: { status: 404, issues: [{ in: 'path', path: '', code: 'not_found' }] },
  },
  {
    id: 'security.global-method',
    from: 'security.top.level.spec.ts › security.top.level › should return 405 if apikey exist, but invalid method used',
    spec: 'eov/resources/security.top.level.yaml',
    request: { headers: { 'x-api-key': 'test' }, method: 'POST', url: '/v1/api_key' },
    expect: { status: 405, issues: [{ in: 'method', path: '', code: 'method_not_allowed' }] },
  },
  {
    id: 'security.global-query',
    from: 'security.top.level.spec.ts › security.top.level › should return 200 if apikey exist as query param',
    spec: 'eov/resources/security.top.level.yaml',
    request: { method: 'GET', url: '/v1/api_query_key?APIKey=test' },
    expect: { status: 200, validated: { query: { APIKey: 'test' } } },
  },
  {
    id: 'security.global-query-extra',
    from: 'security.top.level.spec.ts › security.top.level › should return 200 if apikey exist as query param with another query parmeter in the request',
    spec: 'eov/resources/security.top.level.yaml',
    request: { method: 'GET', url: '/v1/api_query_keys?APIKey=test?param1=anotherTest' },
    expect: { status: 200, validated: { query: { APIKey: 'test?param1=anotherTest' } } },
  },
  {
    id: 'security.global-query-optional',
    from: 'security.top.level.spec.ts › security.top.level › should return 200 if apikey exist as query param with no query parmeter in the request but in the spec',
    spec: 'eov/resources/security.top.level.yaml',
    request: { method: 'GET', url: '/v1/api_query_keys?APIKey=test' },
    expect: { status: 200, validated: { query: { APIKey: 'test' } } },
  },
  {
    id: 'security.global-anonymous',
    from: 'security.top.level.spec.ts › security.top.level › should return 200 if apikey or anonymous',
    spec: 'eov/resources/security.top.level.yaml',
    request: { method: 'GET', url: '/v1/api_key_or_anonymous' },
    expect: { status: 200, route: '/v1/api_key_or_anonymous' },
  },
  {
    id: 'security.override-missing',
    from: 'security.top.level.spec.ts › security.top.level › should override api key with bearer and return 401 if bearer is missing',
    spec: 'eov/resources/security.top.level.yaml',
    request: { method: 'GET', url: '/v1/bearer' },
    expect: unauthorized,
    differs: authorizationPointer,
  },
  {
    id: 'security.override-bearer',
    from: 'security.top.level.spec.ts › security.top.level › should override api key with bearer and return 200',
    spec: 'eov/resources/security.top.level.yaml',
    request: { headers: { authorization: 'Bearer XXX' }, method: 'GET', url: '/v1/bearer' },
    expect: { status: 200, route: '/v1/bearer' },
  },
  {
    id: 'security.override-anonymous',
    from: 'security.top.level.spec.ts › security.top.level › should override api key with anonymous',
    spec: 'eov/resources/security.top.level.yaml',
    request: { method: 'GET', url: '/v1/anonymous_2' },
    expect: { status: 200, route: '/v1/anonymous_2' },
  },
  {
    id: 'security.override-empty',
    from: 'security.top.level.spec.ts › security.top.level › should override api key with anonymous (2)',
    spec: 'eov/resources/security.top.level.yaml',
    request: { method: 'GET', url: '/v1/anonymous' },
    expect: { status: 200, route: '/v1/anonymous' },
  },
  {
    id: 'security.forbidden-before-query',
    from: 'security.handlers.spec.ts › security.handlers › should return 403 if test_key handler throws exception',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, testKey: key } } },
    request: { method: 'GET', url: '/v1/test_key?key=wrong&unknown=1' },
    expect: { status: 403, issues: [{ in: 'query', path: '/key', code: 'forbidden' }] },
  },
  {
    id: 'security.unauthorized-before-query',
    from: 'security.handlers.spec.ts › security.handlers › should return 401 if apikey header is missing',
    spec: 'eov/resources/security.yaml',
    options: { validateSecurity: { handlers: { ...unusedHandlers, ApiKeyAuth: accept } } },
    request: { method: 'GET', url: '/v1/api_key?unknown=1' },
    expect: { status: 401, issues: [{ in: 'header', path: '/x-api-key', code: 'unauthorized' }] },
  },
];
