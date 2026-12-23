import type { Case, Expectation } from './types.ts';

const pets =
  '/v1/pets?name=max&tags=one%2Ctwo%2Cthree&limit=10&breed=german_shepherd&owner_name=carmine';
const unknown = pets + '&unknown_prop=test';
const spec = 'eov/resources/query.params.yaml';
const ok = { status: 200 };

function invalid(path: string, code: string): Expectation {
  return { status: 400, issues: [{ in: 'query', path, code }] };
}

const literalBrackets = {
  reason:
    'Preserve declared bracket names. EOV looks for schema metadata on the query itself, so HTTP requests turn filter[name] into an unknown filter object.',
  eov: invalid('/filter', 'unknown_parameter'),
};

const user = { status: 200, validated: { query: { id: { role: 'admin', firstName: 'Alex' } } } };

export const queryCases: readonly Case[] = [
  {
    id: 'query/known',
    from: 'query.params.spec.ts › express-openapi-validator › should pass if known query params are specified',
    spec,
    request: { method: 'GET', url: pets },
    expect: ok,
  },
  {
    id: 'query/none-declared',
    from: 'query.params.spec.ts › express-openapi-validator › should reject any query param when endpoint declares none',
    spec,
    request: { method: 'GET', url: '/v1/no_query_params?name=max' },
    expect: invalid('/name', 'unknown_parameter'),
  },
  {
    id: 'query/none-sent',
    from: 'query.params.spec.ts › express-openapi-validator › should return 200 if no query params are supplied',
    spec,
    request: { method: 'GET', url: '/v1/no_query_params' },
    expect: ok,
  },
  {
    id: 'query/unknown',
    web: true,
    from: 'query.params.spec.ts › express-openapi-validator › should fail if unknown query param is specified',
    spec,
    request: { method: 'GET', url: unknown },
    expect: invalid('/unknown_prop', 'unknown_parameter'),
  },
  {
    id: 'query/operation-allows',
    from: 'query.params.spec.ts › express-openapi-validator › should return 200 if operation overrides x-eov-allow-unknown-query-parameters=true',
    spec,
    request: {
      method: 'GET',
      url: '/v1/unknown_query_params/allow?value=foobar&unknown_prop=test',
    },
    expect: ok,
  },
  {
    id: 'query/empty-breed',
    from: 'query.params.spec.ts › express-openapi-validator › should not allow empty query param value',
    spec,
    request: { method: 'GET', url: pets.replace('german_shepherd', '') },
    expect: invalid('/breed', 'empty_value'),
  },
  {
    id: 'query/empty-name',
    from: 'query.params.spec.ts › express-openapi-validator › should allow empty query param value with allowEmptyValue: true',
    spec,
    request: { method: 'GET', url: pets.replace('max', '') },
    expect: ok,
  },
  {
    id: 'query/empty-name-single-tag',
    from: "query.params.spec.ts › express-openapi-validator › should succeed when query param 'name' has empty value and sets allowEmptyValue: true",
    spec,
    request: { method: 'GET', url: pets.replace('max', '').replace('one%2Ctwo%2Cthree', 'one') },
    expect: ok,
  },
  {
    id: 'query/reserved',
    from: 'query.params.spec.ts › express-openapi-validator › should not allow reserved characters',
    spec,
    request: { method: 'GET', url: '/v1/no_reserved?value=ThisHas$ReservedChars!' },
    expect: invalid('/value', 'reserved_character'),
  },
  {
    id: 'query/reserved-allowed',
    from: 'query.params.spec.ts › express-openapi-validator › should may allow reserved characters when allowedReserved: true',
    spec,
    request: { method: 'GET', url: '/v1/allow_reserved?value=ThisHas$ReservedChars!' },
    expect: ok,
  },
  {
    id: 'query/bare-tags',
    from: 'query.params.spec.ts › express-openapi-validator › should treat a valueless `explode: false` query param like an empty value',
    spec,
    request: { method: 'GET', url: '/v1/no_explode?tags' },
    expect: invalid('/tags', 'empty_value'),
  },
  {
    id: 'query/empty-tags',
    from: 'query.params.spec.ts › express-openapi-validator › should treat a valueless `explode: false` query param like an empty value',
    spec,
    request: { method: 'GET', url: '/v1/no_explode?tags=' },
    expect: invalid('/tags', 'empty_value'),
  },
  {
    id: 'query/required-bare-tags',
    from: 'query.params.spec.ts › express-openapi-validator › should return 400, not 500, for a valueless required explode: false query param',
    spec,
    request: { method: 'GET', url: '/v1/no_explode/required?tags' },
    expect: invalid('/tags', 'empty_value'),
  },
  {
    id: 'query/allow-unknown-known',
    from: 'query.params.allow.unknown.spec.ts › express-openapi-validator › should pass if known query params are specified',
    spec,
    options: { validateRequests: { allowUnknownQueryParameters: true } },
    request: { method: 'GET', url: pets },
    expect: ok,
  },
  {
    id: 'query/allow-unknown',
    from: 'query.params.allow.unknown.spec.ts › express-openapi-validator › should not fail if unknown query param is specified',
    spec,
    options: { validateRequests: { allowUnknownQueryParameters: true } },
    request: { method: 'GET', url: unknown },
    expect: ok,
  },
  {
    id: 'query/operation-disallows',
    from: 'query.params.allow.unknown.spec.ts › express-openapi-validator › should fail if operation overrides x-eov-allow-unknown-query-parameters=false',
    spec,
    options: { validateRequests: { allowUnknownQueryParameters: true } },
    request: {
      method: 'GET',
      url: '/v1/unknown_query_params/disallow?value=foobar&unknown_prop=test',
    },
    expect: invalid('/unknown_prop', 'unknown_parameter'),
  },
  {
    id: 'query/form-object',
    from: 'query.object.explode.spec.ts › query object with explode:false › should correctly parse query parameter with style:form and explode:false',
    spec: 'eov/resources/query.object.explode.yaml',
    request: { method: 'GET', url: '/v1/users?id=role,admin,firstName,Alex' },
    expect: user,
  },
  {
    id: 'query/encoded-object',
    from: 'query.object.explode.spec.ts › query object with explode:false › should correctly parse query parameter with style:form and explode:false using url encoded values',
    spec: 'eov/resources/query.object.explode.yaml',
    request: {
      method: 'GET',
      url: '/v1/users?id=%7B%22role%22%3A%22admin%22%2C%22firstName%22%3A%22Alex%22%7D',
    },
    differs: {
      reason: 'Form objects require alternating keys and values. EOV also accepts encoded JSON.',
      eov: user,
    },
    expect: invalid('/id', 'type'),
  },
  {
    id: 'query/additional',
    from: 'additional.props.query.params.spec.ts › express-openapi-validator › should allow additional / unknown properties properties',
    spec: 'eov/resources/additional.props.query.params.yaml',
    request: { method: 'GET', url: '/params_with_additional_props?required=1&test=test' },
    expect: ok,
  },
  {
    id: 'query/additional-missing-required',
    from: 'additional.props.query.params.spec.ts › express-openapi-validator › should return 400 on missing required prop (when using additional props explode object)',
    spec: 'eov/resources/additional.props.query.params.yaml',
    request: { method: 'GET', url: '/params_with_additional_props?test=test' },
    expect: invalid('/required', 'required'),
  },
  {
    id: 'query/brackets-literal',
    from: 'query.bracket.notation.spec.ts › RequestParameterMutator - handleBracketNotationQueryFields › should preserve literal bracket notation when defined in the spec',
    spec: 'eov/inline/query.bracket.notation.yaml',
    request: { method: 'GET', url: '/test?filter[name]=test' },
    differs: literalBrackets,
    expect: { status: 200, validated: { query: { 'filter[name]': 'test' } } },
  },
  {
    id: 'query/brackets-nested',
    from: 'query.bracket.notation.spec.ts › RequestParameterMutator - handleBracketNotationQueryFields › should parse bracket notation as nested object when not defined in spec',
    spec: 'eov/inline/query.bracket.notation.yaml',
    request: { method: 'GET', url: '/test?user[name]=John&user[age]=30' },
    expect: { status: 200, validated: { query: { user: { name: 'John', age: '30' } } } },
  },
  {
    id: 'query/brackets-mixed',
    from: 'query.bracket.notation.spec.ts › RequestParameterMutator - handleBracketNotationQueryFields › should handle mixed literal and nested bracket notation',
    spec: 'eov/inline/query.bracket.notation.yaml',
    request: { method: 'GET', url: '/test?filter[name]=test&user[age]=30' },
    differs: literalBrackets,
    expect: { status: 200, validated: { query: { 'filter[name]': 'test', user: { age: '30' } } } },
  },
  {
    id: 'query/brackets-plain',
    from: 'query.bracket.notation.spec.ts › RequestParameterMutator - handleBracketNotationQueryFields › should not modify parameters without brackets',
    spec: 'eov/inline/query.bracket.notation.yaml',
    request: { method: 'GET', url: '/plain?simple=value&another=test' },
    expect: { status: 200, validated: { query: { simple: 'value', another: 'test' } } },
  },
];
