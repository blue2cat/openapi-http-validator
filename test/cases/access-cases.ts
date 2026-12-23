import type { Case } from './types.ts';

const nestedProduct = {
  name: 'some name',
  price: 10.99,
  password: 'password_value',
  reviews: [{ rating: 5, review_password: 'review_password_value' }],
};

export const accessCases: readonly Case[] = [
  {
    id: 'access.any-of-omit-id',
    from: 'oneof.readonly.spec.ts › one.of readonly › post type anyOf (without readonly id) should pass',
    spec: 'eov/oneof.readonly.yaml',
    request: { method: 'POST', url: '/v1/any_of', json: { type: 'A' } },
    expect: { status: 200, validated: { body: { type: 'A' } } },
  },
  {
    id: 'access.one-of-invalid-type',
    from: 'oneof.readonly.spec.ts › one.of readonly › post type oneOf (without readonly id) should pass',
    spec: 'eov/oneof.readonly.yaml',
    request: { method: 'POST', url: '/v1/one_of', json: { type: 'A' } },
    expect: {
      status: 400,
      issues: [
        { in: 'body', path: '/type', code: 'enum' },
        { in: 'body', path: '/type', code: 'enum' },
        { in: 'body', path: '', code: 'oneOf' },
      ],
    },
    differs: {
      reason: 'Neither branch accepts A. EOV reports the unmapped discriminator.',
      eov: { status: 400, issues: [{ in: 'body', path: '/type', code: 'discriminator' }] },
    },
  },
  {
    id: 'access.one-of-omit-id',
    from: 'oneof.readonly.spec.ts › one.of readonly › post type oneOf (without readonly id) should pass (2)',
    spec: 'eov/oneof.readonly.yaml',
    request: { method: 'POST', url: '/v1/one_of', json: { type: 'C' } },
    expect: { status: 400, issues: [{ in: 'body', path: '', code: 'oneOf' }] },
    differs: {
      reason: 'Both branches accept C. EOV uses the discriminator to select just one.',
      eov: { status: 200, validated: { body: { type: 'C' } } },
    },
  },
  {
    id: 'access.omit-only-required',
    from: 'oneof.readonly.spec.ts › one.of readonly › post type anyof without providing the single required readonly property should pass',
    spec: 'eov/oneof.readonly.yaml',
    request: { method: 'POST', url: '/v1/one_of', json: { type: 'C' } },
    expect: { status: 400, issues: [{ in: 'body', path: '', code: 'oneOf' }] },
    differs: {
      reason: 'Both branches accept C. EOV uses the discriminator to select just one.',
      eov: { status: 200, validated: { body: { type: 'C' } } },
    },
  },
  {
    id: 'access.invalid-discriminator',
    from: 'oneof.readonly.spec.ts › one.of readonly › should fail if posting anyof with bad discriminator',
    spec: 'eov/oneof.readonly.yaml',
    request: { method: 'POST', url: '/v1/one_of', json: { type: 'A' } },
    expect: {
      status: 400,
      issues: [
        { in: 'body', path: '/type', code: 'enum' },
        { in: 'body', path: '/type', code: 'enum' },
        { in: 'body', path: '', code: 'oneOf' },
      ],
    },
    differs: {
      reason: 'Neither branch accepts A. EOV reports the unmapped discriminator.',
      eov: { status: 400, issues: [{ in: 'body', path: '/type', code: 'discriminator' }] },
    },
  },
  {
    id: 'access.strip-read-only',
    from: 'read.only.removeadditional.spec.ts › express-openapi-validator › should remove read only properties in requests thanks to removeAdditional',
    spec: 'eov/resources/read.only.yaml',
    options: { validateRequests: { removeAdditionalProperties: true }, validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/products',
      json: { id: 'id_1', name: 'some name', price: 10.99, created_at: '2020-12-20T07:28:19.213Z' },
    },
    expect: {
      status: 200,
      validated: { body: { name: 'some name', price: 10.99 } },
      body: { id: 'id_1', name: 'some name', price: 10.99, created_at: '2020-12-20T07:28:19.213Z' },
    },
    respond: {
      body: { id: 'id_1', name: 'some name', price: 10.99, created_at: '2020-12-20T07:28:19.213Z' },
    },
  },
  {
    id: 'access.strip-allow-response',
    from: 'read.only.removeadditional.spec.ts › express-openapi-validator › should allow read only properties in responses',
    spec: 'eov/resources/read.only.yaml',
    options: { validateRequests: { removeAdditionalProperties: true }, validateResponses: true },
    request: { method: 'GET', url: '/v1/products' },
    expect: {
      status: 200,
      body: [{ id: 'id_1', name: 'name_1', price: 9.99, created_at: '2020-12-20T07:28:19.213Z' }],
    },
    respond: {
      body: [{ id: 'id_1', name: 'name_1', price: 9.99, created_at: '2020-12-20T07:28:19.213Z' }],
    },
  },
  {
    id: 'access.strip-inline',
    from: 'read.only.removeadditional.spec.ts › express-openapi-validator › should remove read only inlined properties in requests thanks to removeAdditional',
    spec: 'eov/resources/read.only.yaml',
    options: { validateRequests: { removeAdditionalProperties: true }, validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/products/inlined',
      json: { id: 'id_1', name: 'some name', price: 10.99, created_at: '2020-12-20T07:28:19.213Z' },
    },
    expect: {
      status: 200,
      validated: { body: { name: 'some name', price: 10.99 } },
      body: { id: 'id_1', name: 'some name', price: 10.99, created_at: '2020-12-20T07:28:19.213Z' },
    },
    respond: {
      body: { id: 'id_1', name: 'some name', price: 10.99, created_at: '2020-12-20T07:28:19.213Z' },
    },
  },
  {
    id: 'access.strip-nested',
    from: 'read.only.removeadditional.spec.ts › express-openapi-validator › should remove read only properties in requests (nested and deep nested schema $refs) thanks to removeAdditional',
    spec: 'eov/resources/read.only.yaml',
    options: { validateRequests: { removeAdditionalProperties: true }, validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/products/nested',
      json: {
        id: 'id_1',
        name: 'some name',
        price: 10.99,
        created_at: '2020-12-20T07:28:19.213Z',
        reviews: [{ id: 10, rating: 5 }],
      },
    },
    expect: {
      status: 200,
      validated: { body: { name: 'some name', price: 10.99, reviews: [{ rating: 5 }] } },
      body: {
        id: 'test',
        name: 'some name',
        price: 10.99,
        created_at: '2020-12-20T07:28:19.213Z',
        reviews: [{ id: 99, rating: 5 }],
      },
    },
    respond: {
      body: {
        id: 'test',
        name: 'some name',
        price: 10.99,
        created_at: '2020-12-20T07:28:19.213Z',
        reviews: [{ id: 99, rating: 5 }],
      },
    },
  },
  {
    id: 'access.strip-required-ref',
    from: 'read.only.removeadditional.spec.ts › express-openapi-validator › should pass validation if required read only properties to be missing from request ($ref)',
    spec: 'eov/resources/read.only.yaml',
    options: { validateRequests: { removeAdditionalProperties: true }, validateResponses: true },
    request: { method: 'POST', url: '/v1/user?include_id=true', json: { username: 'test' } },
    expect: {
      status: 200,
      validated: { query: { include_id: true }, body: { username: 'test' } },
      body: { username: 'test', id: 'test_id' },
    },
    respond: { body: { username: 'test', id: 'test_id' } },
  },
  {
    id: 'access.strip-required-inline',
    from: 'read.only.removeadditional.spec.ts › express-openapi-validator › should pass validation if required read only properties to be missing from request (inlined)',
    spec: 'eov/resources/read.only.yaml',
    options: { validateRequests: { removeAdditionalProperties: true }, validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/user_inlined?include_id=true',
      json: { username: 'test' },
    },
    expect: {
      status: 200,
      validated: { query: { include_id: true }, body: { username: 'test' } },
      body: { username: 'test', id: 'test_id' },
    },
    respond: { body: { username: 'test', id: 'test_id' } },
  },
  {
    id: 'access.strip-charset',
    from: 'read.only.removeadditional.spec.ts › express-openapi-validator › should pass validation if required read only properties to be missing from request (with charset)',
    spec: 'eov/resources/read.only.yaml',
    options: { validateRequests: { removeAdditionalProperties: true }, validateResponses: true },
    request: {
      headers: { 'content-type': 'application/json; charset=utf-8' },
      method: 'POST',
      url: '/v1/user_inlined?include_id=true',
      json: { username: 'test' },
    },
    expect: {
      status: 200,
      validated: { query: { include_id: true }, body: { username: 'test' } },
      body: { username: 'test', id: 'test_id' },
    },
    respond: { body: { username: 'test', id: 'test_id' } },
  },
  {
    id: 'access.strip-required-response',
    from: 'read.only.removeadditional.spec.ts › express-openapi-validator › should fail validation if required read only properties is missing from the response',
    spec: 'eov/resources/read.only.yaml',
    options: { validateRequests: { removeAdditionalProperties: true }, validateResponses: true },
    request: { method: 'POST', url: '/v1/user', json: { username: 'test' } },
    expect: {
      status: 500,
      issues: [{ in: 'response', path: '/id', code: 'required' }],
      validated: { body: { username: 'test' } },
    },
    respond: { body: { username: 'test' } },
  },
  {
    id: 'access.strip-all-of',
    from: 'read.only.removeadditional.spec.ts › express-openapi-validator › should require readonly required property in response',
    spec: 'eov/resources/read.only.yaml',
    options: { validateRequests: { removeAdditionalProperties: true }, validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/readonly_required_allof?include_id=true',
      json: { optional: 'test' },
    },
    expect: {
      status: 200,
      validated: { query: { include_id: true }, body: { optional: 'test' } },
      body: { name: 'My Name', id: 'test_id' },
    },
    respond: { body: { name: 'My Name', id: 'test_id' } },
  },
  {
    id: 'access.strip-missing-all-of',
    from: 'read.only.removeadditional.spec.ts › express-openapi-validator › should return 500 if readonly required property is missing from response',
    spec: 'eov/resources/read.only.yaml',
    options: { validateRequests: { removeAdditionalProperties: true }, validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/readonly_required_allof?include_id=false',
      json: { optional: 'test' },
    },
    expect: {
      status: 500,
      issues: [{ in: 'response', path: '/id', code: 'required' }],
      validated: { query: { include_id: false }, body: { optional: 'test' } },
    },
    respond: { body: { name: 'My Name' } },
  },
  {
    id: 'access.reject-read-only',
    from: 'read.only.spec.ts › express-openapi-validator › should not allow read only properties in requests',
    spec: 'eov/resources/read.only.yaml',
    options: { validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/products',
      json: { id: 'id_1', name: 'some name', price: 10.99, created_at: '2020-12-20T07:28:19.213Z' },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '/id', code: 'readOnly' }] },
    respond: {
      body: { id: 'id_1', name: 'some name', price: 10.99, created_at: '2020-12-20T07:28:19.213Z' },
    },
  },
  {
    id: 'access.allow-response',
    from: 'read.only.spec.ts › express-openapi-validator › should allow read only properties in responses',
    spec: 'eov/resources/read.only.yaml',
    options: { validateResponses: true },
    request: { method: 'GET', url: '/v1/products' },
    expect: {
      status: 200,
      body: [{ id: 'id_1', name: 'name_1', price: 9.99, created_at: '2020-12-20T07:28:19.213Z' }],
    },
    respond: {
      body: [{ id: 'id_1', name: 'name_1', price: 9.99, created_at: '2020-12-20T07:28:19.213Z' }],
    },
  },
  {
    id: 'access.reject-inline',
    from: 'read.only.spec.ts › express-openapi-validator › should not allow read only inlined properties in requests',
    spec: 'eov/resources/read.only.yaml',
    options: { validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/products/inlined',
      json: { id: 'id_1', name: 'some name', price: 10.99, created_at: '2020-12-20T07:28:19.213Z' },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '/id', code: 'readOnly' }] },
    respond: {
      body: { id: 'id_1', name: 'some name', price: 10.99, created_at: '2020-12-20T07:28:19.213Z' },
    },
  },
  {
    id: 'access.reject-nested',
    from: 'read.only.spec.ts › express-openapi-validator › should not allow read only properties in requests (nested schema $refs)',
    spec: 'eov/resources/read.only.yaml',
    options: { validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/products/nested',
      json: {
        id: 'id_1',
        name: 'some name',
        price: 10.99,
        created_at: '2020-12-20T07:28:19.213Z',
        reviews: [{ id: 'review_id', rating: 5 }],
      },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '/id', code: 'readOnly' }] },
    respond: {
      body: {
        id: 'test',
        name: 'some name',
        price: 10.99,
        created_at: '2020-12-20T07:28:19.213Z',
        reviews: [{ id: 99, rating: 5 }],
      },
    },
  },
  {
    id: 'access.reject-deep',
    from: 'read.only.spec.ts › express-openapi-validator › should not allow read only properties in requests (deep nested schema $refs)',
    spec: 'eov/resources/read.only.yaml',
    options: { validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/products/nested',
      json: { name: 'some name', price: 10.99, reviews: [{ id: 10, rating: 5 }] },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '/reviews/0/id', code: 'readOnly' }] },
    respond: {
      body: {
        name: 'some name',
        price: 10.99,
        reviews: [{ id: 99, rating: 5 }],
        id: 'test',
        created_at: '2020-12-20T07:28:19.213Z',
      },
    },
  },
  {
    id: 'access.required-ref',
    from: 'read.only.spec.ts › express-openapi-validator › should pass validation if required read only properties to be missing from request ($ref)',
    spec: 'eov/resources/read.only.yaml',
    options: { validateResponses: true },
    request: { method: 'POST', url: '/v1/user?include_id=true', json: { username: 'test' } },
    expect: {
      status: 200,
      validated: { query: { include_id: true }, body: { username: 'test' } },
      body: { username: 'test', id: 'test_id' },
    },
    respond: { body: { username: 'test', id: 'test_id' } },
  },
  {
    id: 'access.required-inline',
    from: 'read.only.spec.ts › express-openapi-validator › should pass validation if required read only properties to be missing from request (inlined)',
    spec: 'eov/resources/read.only.yaml',
    options: { validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/user_inlined?include_id=true',
      json: { username: 'test' },
    },
    expect: {
      status: 200,
      validated: { query: { include_id: true }, body: { username: 'test' } },
      body: { username: 'test', id: 'test_id' },
    },
    respond: { body: { username: 'test', id: 'test_id' } },
  },
  {
    id: 'access.charset',
    from: 'read.only.spec.ts › express-openapi-validator › should pass validation if required read only properties to be missing from request (with charset)',
    spec: 'eov/resources/read.only.yaml',
    options: { validateResponses: true },
    request: {
      headers: { 'content-type': 'application/json; charset=utf-8' },
      method: 'POST',
      url: '/v1/user_inlined?include_id=true',
      json: { username: 'test' },
    },
    expect: {
      status: 200,
      validated: { query: { include_id: true }, body: { username: 'test' } },
      body: { username: 'test', id: 'test_id' },
    },
    respond: { body: { username: 'test', id: 'test_id' } },
  },
  {
    id: 'access.required-response',
    from: 'read.only.spec.ts › express-openapi-validator › should fail validation if required read only properties is missing from the response',
    spec: 'eov/resources/read.only.yaml',
    options: { validateResponses: true },
    request: { method: 'POST', url: '/v1/user', json: { username: 'test' } },
    expect: {
      status: 500,
      issues: [{ in: 'response', path: '/id', code: 'required' }],
      validated: { body: { username: 'test' } },
    },
    respond: { body: { username: 'test' } },
  },
  {
    id: 'access.all-of',
    from: 'read.only.spec.ts › express-openapi-validator › should require readonly required property in response',
    spec: 'eov/resources/read.only.yaml',
    options: { validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/readonly_required_allof?include_id=true',
      json: { optional: 'test' },
    },
    expect: {
      status: 200,
      validated: { query: { include_id: true }, body: { optional: 'test' } },
      body: { name: 'My Name', id: 'test_id' },
    },
    respond: { body: { name: 'My Name', id: 'test_id' } },
  },
  {
    id: 'access.missing-all-of',
    from: 'read.only.spec.ts › express-openapi-validator › should return 500 if readonly required property is missing from response',
    spec: 'eov/resources/read.only.yaml',
    options: { validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/readonly_required_allof?include_id=false',
      json: { optional: 'test' },
    },
    expect: {
      status: 500,
      issues: [{ in: 'response', path: '/id', code: 'required' }],
      validated: { query: { include_id: false }, body: { optional: 'test' } },
    },
    respond: { body: { name: 'My Name' } },
  },
  {
    id: 'access.strip-write-only',
    from: 'write.only.removeadditional.spec.ts › express-openapi-validator › should remove write only inlined properties in responses thanks to removeAdditional',
    spec: 'eov/resources/write.only.yaml',
    options: { validateResponses: { removeAdditionalProperties: true } },
    request: {
      method: 'POST',
      url: '/v1/products/inlined',
      json: { name: 'some name', role: 'admin', price: 10.99 },
    },
    expect: {
      status: 200,
      validated: { body: { name: 'some name', role: 'admin', price: 10.99 } },
      body: { name: 'some name', price: 10.99 },
    },
    respond: { body: { name: 'some name', role: 'admin', price: 10.99 } },
  },
  {
    id: 'access.strip-clean-response',
    from: 'write.only.removeadditional.spec.ts › express-openapi-validator › should return 200 if no write-only properties are in the responses',
    spec: 'eov/resources/write.only.yaml',
    options: { validateResponses: { removeAdditionalProperties: true } },
    request: {
      method: 'POST',
      url: '/v1/products/inlined?exclude_write_only=true',
      json: { name: 'some name', role: 'admin', price: 10.99 },
    },
    expect: {
      status: 200,
      validated: {
        query: { exclude_write_only: true },
        body: { name: 'some name', role: 'admin', price: 10.99 },
      },
      body: { name: 'some name', price: 10.99 },
    },
    respond: { body: { name: 'some name', price: 10.99 } },
  },
  {
    id: 'access.strip-nested-write-only',
    from: 'write.only.removeadditional.spec.ts › express-openapi-validator › should remove write only properties in responses (nested schema $refs) thanks to removeAdditional',
    spec: 'eov/resources/write.only.yaml',
    options: { validateResponses: { removeAdditionalProperties: true } },
    request: {
      method: 'POST',
      url: '/v1/products/nested',
      json: {
        name: 'some name',
        price: 10.99,
        password: 'password_value',
        reviews: [{ rating: 5, review_password: 'review_password_value' }],
      },
    },
    expect: {
      status: 200,
      validated: {
        body: {
          name: 'some name',
          price: 10.99,
          password: 'password_value',
          reviews: [{ rating: 5, review_password: 'review_password_value' }],
        },
      },
      body: {
        name: 'some name',
        price: 10.99,
        reviews: [{ rating: 5 }],
        id: 'test',
        created_at: '2020-12-20T07:28:19.213Z',
      },
    },
    respond: {
      body: {
        name: 'some name',
        price: 10.99,
        password: 'password_value',
        reviews: [{ role_x: 'admin', rating: 5 }],
        id: 'test',
        created_at: '2020-12-20T07:28:19.213Z',
      },
    },
  },
  {
    id: 'access.reject-inline-request',
    from: 'write.only.spec.ts › express-openapi-validator › should not allow ready only inlined properties in requests',
    spec: 'eov/resources/write.only.yaml',
    options: { validateRequests: { collectAllIssues: true }, validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/products/inlined',
      json: { name: 'some name', price: 10.99, created_at: 'Sat, 19 Dec 2026 04:02:28 GMT' },
    },
    expect: {
      status: 400,
      issues: [
        { in: 'body', path: '/created_at', code: 'readOnly' },
        { in: 'body', path: '/created_at', code: 'format' },
      ],
    },
    respond: {
      body: { name: 'some name', price: 10.99, created_at: 'Sat, 19 Dec 2026 04:02:28 GMT' },
    },
  },
  {
    id: 'access.reject-write-only',
    from: 'write.only.spec.ts › express-openapi-validator › should not allow write only inlined properties in responses',
    spec: 'eov/resources/write.only.yaml',
    options: { validateRequests: { collectAllIssues: true }, validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/products/inlined',
      json: { name: 'some name', role: 'admin', price: 10.99 },
    },
    expect: {
      status: 500,
      issues: [{ in: 'response', path: '/role', code: 'writeOnly' }],
      validated: { body: { name: 'some name', role: 'admin', price: 10.99 } },
    },
    respond: { body: { name: 'some name', role: 'admin', price: 10.99 } },
  },
  {
    id: 'access.clean-response',
    from: 'write.only.spec.ts › express-openapi-validator › should return 200 if no write-only properties are in the responses',
    spec: 'eov/resources/write.only.yaml',
    options: { validateRequests: { collectAllIssues: true }, validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/products/inlined?exclude_write_only=true',
      json: { name: 'some name', role: 'admin', price: 10.99, password: 'password_value' },
    },
    expect: {
      status: 200,
      validated: {
        query: { exclude_write_only: true },
        body: { name: 'some name', role: 'admin', price: 10.99, password: 'password_value' },
      },
      body: { name: 'some name', price: 10.99, password: 'password_value' },
    },
    respond: { body: { name: 'some name', price: 10.99, password: 'password_value' } },
  },
  {
    id: 'access.clean-nested-response',
    from: 'write.only.spec.ts › express-openapi-validator › should return 200 if no write-only properties are in the responses (2)',
    spec: 'eov/resources/write.only.yaml',
    options: { validateRequests: { collectAllIssues: true }, validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/products/nested?exclude_write_only=true',
      json: {
        name: 'some name',
        price: 10.99,
        password: 'password_value',
        reviews: [{ rating: 5, review_password: 'review_password_value' }],
      },
    },
    expect: {
      status: 200,
      validated: {
        query: { exclude_write_only: true },
        body: {
          name: 'some name',
          price: 10.99,
          password: 'password_value',
          reviews: [{ rating: 5, review_password: 'review_password_value' }],
        },
      },
      body: {
        name: 'some name',
        price: 10.99,
        reviews: [{ rating: 5 }],
        id: 'test',
        created_at: '2020-12-20T07:28:19.213Z',
      },
    },
    respond: {
      body: {
        name: 'some name',
        price: 10.99,
        reviews: [{ rating: 5 }],
        id: 'test',
        created_at: '2020-12-20T07:28:19.213Z',
      },
    },
  },
  {
    id: 'access.reject-nested-write-only',
    from: 'write.only.spec.ts › express-openapi-validator › should not allow write only properties in responses (nested schema $refs)',
    spec: 'eov/resources/write.only.yaml',
    options: { validateRequests: { collectAllIssues: true }, validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/products/nested',
      json: nestedProduct,
    },
    expect: {
      status: 500,
      issues: [{ in: 'response', path: '/password', code: 'writeOnly' }],
      validated: { body: nestedProduct },
    },
    differs: {
      reason:
        'The core checks forbidden keys before descending into reviews. EOV visits reviews first.',
      eov: {
        status: 500,
        issues: [{ in: 'response', path: '/reviews/0/role_x', code: 'writeOnly' }],
        validated: { body: nestedProduct },
      },
    },
    respond: {
      body: {
        name: 'some name',
        price: 10.99,
        password: 'password_value',
        reviews: [{ role_x: 'admin', rating: 5 }],
        id: 'test',
        created_at: '2020-12-20T07:28:19.213Z',
      },
    },
  },
  {
    id: 'access.reject-deep-request',
    from: 'write.only.spec.ts › express-openapi-validator › should not allow read only properties in requests (deep nested schema $refs)',
    spec: 'eov/resources/write.only.yaml',
    options: { validateRequests: { collectAllIssues: true }, validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/products/nested?exclude_write_only=true',
      json: { name: 'some name', price: 10.99, reviews: [{ id: 99, role_x: 'admin', rating: 5 }] },
    },
    expect: {
      status: 400,
      issues: [
        { in: 'body', path: '/password', code: 'required' },
        { in: 'body', path: '/reviews/0/review_password', code: 'required' },
        { in: 'body', path: '/reviews/0/id', code: 'readOnly' },
      ],
    },
    respond: {
      body: {
        name: 'some name',
        price: 10.99,
        reviews: [{ rating: 5 }],
        id: 'test',
        created_at: '2020-12-20T07:28:19.213Z',
      },
    },
  },
];
