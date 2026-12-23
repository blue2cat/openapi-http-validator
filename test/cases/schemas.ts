import type { Case } from './types.ts';

const customFormats = {
  'three-digits': { type: 'number', validate: (value: number) => /^[0-9]{3}$/.test(String(value)) },
  'three-letters': /^[A-Za-z]{3}$/,
} as const;

const polyObject = {
  object_type: 'PolyObject1',
  shared_prop1: 'sp1',
  shared_prop2: 'sp2',
  polyObject1SpecificProp1: 'poly1',
};
const invalidMonth = { testDateTimeProperty: '2000-13-03T12:13:14Z' };
const malformedDate = { testDateTimeProperty: 'blah-blah' };
const validDate = { testDateTimeProperty: '2000-02-03T12:13:14Z' };

export const schemaCases: readonly Case[] = [
  {
    id: 'schema.auth-response-ref',
    from: '478.spec.ts › issue #478 › should return 200',
    spec: 'eov/inline/478.yaml',
    options: { validateResponses: true },
    request: {
      method: 'POST',
      url: '/auth',
      json: { email: 'test@test.com', password: 'secret', remember_me: true },
    },
    respond: { body: { token: 'fake_token' } },
    expect: {
      status: 200,
      body: { token: 'fake_token' },
      validated: { body: { email: 'test@test.com', password: 'secret', remember_me: true } },
    },
  },
  {
    id: 'schema.user-inheritance',
    from: '509.spec.ts › 509 schema.preprocessor › should return 200',
    spec: 'eov/inline/509.yaml',
    request: { method: 'GET', url: '/v1/users/aafasdf' },
    respond: { body: [{ id: 1, name: 'sparky', tag: 'test' }] },
    expect: { status: 200, body: [{ id: 1, name: 'sparky', tag: 'test' }] },
  },
  {
    id: 'schema.polymorphic-inheritance',
    from: '511.spec.ts › 511 schema.preprocessor inheritance › should return 201',
    spec: 'eov/inline/511.yaml',
    options: { validateResponses: true },
    request: {
      method: 'POST',
      url: '/example',
      json: polyObject,
    },
    respond: {
      status: 201,
      body: polyObject,
    },
    expect: { status: 400, issues: [{ in: 'body', path: '', code: 'oneOf' }] },
    differs: {
      reason: 'Both branches match. EOV selects a branch by discriminator.',
      eov: {
        status: 201,
        body: polyObject,
        validated: {
          body: polyObject,
        },
      },
    },
  },
  {
    id: 'schema.ignore-stoplight',
    from: 'ajv.resolves.more.than.one.schema.spec.ts › AJV: reference resolves to more than one schema › it should ignore x-stoplight properties',
    spec: 'eov/inline/ajv.resolves.more.than.one.schema.yaml',
    request: { method: 'GET', url: '/bear' },
    respond: { body: { type: 'Black Bear' } },
    expect: { status: 200, body: { type: 'Black Bear' } },
  },
  {
    id: 'schema.all-of',
    from: 'all.of.spec.ts › express-openapi-validator › should validate allOf',
    spec: 'eov/resources/all.of.yaml',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'POST', url: '/v1/all_of', json: { id: 1, name: 'jim' } },
    expect: { status: 200 },
  },
  {
    id: 'schema.all-of-missing-id',
    from: 'all.of.spec.ts › express-openapi-validator › should fail validation due to missing required id field',
    spec: 'eov/resources/all.of.yaml',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'POST', url: '/v1/all_of', json: { name: 1 } },
    expect: {
      status: 400,
      issues: [
        { in: 'body', path: '/name', code: 'type' },
        { in: 'body', path: '/id', code: 'required' },
      ],
    },
  },
  {
    id: 'schema.all-of-missing-name',
    from: 'all.of.spec.ts › express-openapi-validator › should fail validation due to missing required name field',
    spec: 'eov/resources/all.of.yaml',
    options: { validateRequests: { collectAllIssues: true } },
    request: { method: 'POST', url: '/v1/all_of', json: { id: 1 } },
    expect: { status: 400, issues: [{ in: 'body', path: '/name', code: 'required' }] },
  },
  {
    id: 'schema.circular',
    from: 'circular.spec.ts › express-openapi-validator › should validate circular ref successfully',
    spec: 'eov/resources/circular.yaml',
    request: {
      method: 'POST',
      url: '/v1/circular',
      json: {
        id: 1,
        name: 'dad',
        favorite: { id: 1, name: 'dad' },
        children: [
          { id: 2, name: 'tyler' },
          { id: 3, name: 'taylor' },
        ],
      },
    },
    expect: { status: 200 },
  },
  {
    id: 'schema.one-of-first',
    from: 'one.of.spec.ts › express-openapi-validator › should return 200 one first oneOf option',
    spec: 'eov/resources/one.of.yaml',
    request: {
      method: 'POST',
      url: '/v1/one_of',
      json: { id: 'some_id', array_of_oneofs: [{ type: 'type_1', unique_one: 'unique_one' }] },
    },
    expect: { status: 200 },
  },
  {
    id: 'schema.one-of-second',
    from: 'one.of.spec.ts › express-openapi-validator › should return 200 one second oneOf option',
    spec: 'eov/resources/one.of.yaml',
    request: {
      method: 'POST',
      url: '/v1/one_of',
      json: { id: 'some_id', array_of_oneofs: [{ type: 'type_2', unique_two: 'unique_two' }] },
    },
    expect: { status: 200 },
  },
  {
    id: 'schema.one-of-invalid',
    from: 'one.of.spec.ts › express-openapi-validator › should return 400 for invalid oneOf option',
    spec: 'eov/resources/one.of.yaml',
    request: {
      method: 'POST',
      url: '/v1/one_of',
      json: { id: 'some_id', array_of_oneofs: [{ type: 'type_2', unique_three: 'unique_three' }] },
    },
    expect: {
      status: 400,
      issues: [
        { in: 'body', path: '/array_of_oneofs/0/unique_one', code: 'required' },
        { in: 'body', path: '/array_of_oneofs/0/unique_two', code: 'required' },
        { in: 'body', path: '/array_of_oneofs/0', code: 'oneOf' },
      ],
    },
  },
  {
    id: 'schema.one-of-b-first',
    from: 'one.of.spec.ts › express-openapi-validator › should return 200 on first oneOf (b) option',
    spec: 'eov/resources/one.of.yaml',
    request: {
      method: 'POST',
      url: '/v1/one_of_b',
      json: {
        id: 'some_id',
        array_of_oneofs: [{ type: 'type_1', unique_one: 'unique_one', value: 1 }],
      },
    },
    expect: { status: 200 },
  },
  {
    id: 'schema.one-of-b-second',
    from: 'one.of.spec.ts › express-openapi-validator › should return 200 on second oneOf (b) option',
    spec: 'eov/resources/one.of.yaml',
    request: {
      method: 'POST',
      url: '/v1/one_of_b',
      json: {
        id: 'some_id',
        array_of_oneofs: [{ type: 'type_2', unique_two: 'unique_two', value: 2 }],
      },
    },
    expect: { status: 200 },
  },
  {
    id: 'schema.one-of-b-invalid',
    from: 'one.of.spec.ts › express-openapi-validator › should return 400 for invalid oneOf (b) option',
    spec: 'eov/resources/one.of.yaml',
    request: {
      method: 'POST',
      url: '/v1/one_of_b',
      json: { id: 'some_id', array_of_oneofs: [{ type: 'type_2', unique_three: 'unique_three' }] },
    },
    expect: {
      status: 400,
      issues: [
        { in: 'body', path: '/array_of_oneofs/0/value', code: 'required' },
        { in: 'body', path: '/array_of_oneofs/0/value', code: 'required' },
        { in: 'body', path: '/array_of_oneofs/0', code: 'oneOf' },
      ],
    },
  },
  {
    id: 'schema.implicit-dog',
    from: 'one.of.2.spec.ts › oneOf with discriminator › /discriminator_implied › should return 200 for dog',
    spec: 'eov/resources/one.of.2.yaml',
    request: {
      method: 'POST',
      url: '/v1/discriminator_implied',
      json: { pet_type: 'DogObject', bark: true, breed: 'Dingo' },
    },
    expect: {
      status: 200,
      validated: { body: { pet_type: 'DogObject', bark: true, breed: 'Dingo' } },
    },
  },
  {
    id: 'schema.implicit-cat-default',
    from: 'one.of.2.spec.ts › oneOf with discriminator › /discriminator_implied › should return 200 for cat and populate default color',
    spec: 'eov/resources/one.of.2.yaml',
    request: {
      method: 'POST',
      url: '/v1/discriminator_implied',
      json: { pet_type: 'CatObject', hunts: true, age: 10 },
    },
    expect: {
      status: 200,
      validated: { body: { pet_type: 'CatObject', hunts: true, age: 10, color: 'gray' } },
    },
  },
  {
    id: 'schema.implicit-wrong-properties',
    from: 'one.of.2.spec.ts › oneOf with discriminator › /discriminator_implied › should return 400 for dog with cat props',
    spec: 'eov/resources/one.of.2.yaml',
    request: {
      method: 'POST',
      url: '/v1/discriminator_implied',
      json: { pet_type: 'DogObject', hunts: true, age: 3 },
    },
    expect: {
      status: 400,
      issues: [
        { in: 'body', path: '/bark', code: 'required' },
        { in: 'body', path: '/pet_type', code: 'enum' },
        { in: 'body', path: '', code: 'oneOf' },
      ],
    },
    differs: {
      reason: 'Neither branch matches. EOV reports only the selected branch’s missing field.',
      eov: { status: 400, issues: [{ in: 'body', path: '/bark', code: 'required' }] },
    },
  },
  {
    id: 'schema.implicit-invalid',
    from: 'one.of.2.spec.ts › oneOf with discriminator › /discriminator_implied › should return 400 a bad discriminator',
    spec: 'eov/resources/one.of.2.yaml',
    request: {
      method: 'POST',
      url: '/v1/discriminator_implied',
      json: { pet_type: 'dog', bark: true, breed: 'Dingo' },
    },
    expect: { status: 200, validated: { body: { pet_type: 'dog', bark: true, breed: 'Dingo' } } },
    differs: {
      reason: 'The DogObject enum accepts this value. EOV requires a discriminator mapping.',
      eov: { status: 400, issues: [{ in: 'body', path: '/pet_type', code: 'discriminator' }] },
    },
  },
  {
    id: 'schema.mapped-invalid',
    from: 'one.of.2.spec.ts › oneOf with discriminator › /pets › should return 400 a bad discriminator',
    spec: 'eov/resources/one.of.2.yaml',
    request: {
      method: 'POST',
      url: '/v1/pets',
      json: { pet_type: 'DogObject', bark: true, breed: 'Dingo' },
    },
    expect: {
      status: 200,
      validated: { body: { pet_type: 'DogObject', bark: true, breed: 'Dingo' } },
    },
    differs: {
      reason: 'The DogObject enum accepts this value. EOV requires a discriminator mapping.',
      eov: { status: 400, issues: [{ in: 'body', path: '/pet_type', code: 'discriminator' }] },
    },
  },
  {
    id: 'schema.mapped-dog',
    from: 'one.of.2.spec.ts › oneOf with discriminator › /pets › should return 200 for dog',
    spec: 'eov/resources/one.of.2.yaml',
    request: {
      method: 'POST',
      url: '/v1/pets',
      json: { pet_type: 'dog', bark: true, breed: 'Dingo' },
    },
    expect: { status: 200, validated: { body: { pet_type: 'dog', bark: true, breed: 'Dingo' } } },
  },
  {
    id: 'schema.mapped-puppy',
    from: 'one.of.2.spec.ts › oneOf with discriminator › /pets › should return 200 for puppy',
    spec: 'eov/resources/one.of.2.yaml',
    request: {
      method: 'POST',
      url: '/v1/pets',
      json: { pet_type: 'puppy', bark: true, breed: 'Dingo' },
    },
    expect: { status: 200, validated: { body: { pet_type: 'puppy', bark: true, breed: 'Dingo' } } },
  },
  {
    id: 'schema.mapped-cat',
    from: 'one.of.2.spec.ts › oneOf with discriminator › /pets › should return 200 for cat',
    spec: 'eov/resources/one.of.2.yaml',
    request: { method: 'POST', url: '/v1/pets', json: { pet_type: 'cat', hunts: true, age: 1 } },
    expect: {
      status: 200,
      validated: { body: { pet_type: 'cat', hunts: true, age: 1, color: 'gray' } },
    },
  },
  {
    id: 'schema.mapped-kitty',
    from: 'one.of.2.spec.ts › oneOf with discriminator › /pets › should return 200 for kitty',
    spec: 'eov/resources/one.of.2.yaml',
    request: { method: 'POST', url: '/v1/pets', json: { pet_type: 'kitty', hunts: true, age: 1 } },
    expect: {
      status: 200,
      validated: { body: { pet_type: 'kitty', hunts: true, age: 1, color: 'gray' } },
    },
  },
  {
    id: 'schema.all-invalid',
    from: 'one.of.2.spec.ts › oneOf with discriminator › /pets_all › should return 400 a bad discriminator',
    spec: 'eov/resources/one.of.2.yaml',
    request: {
      method: 'POST',
      url: '/v1/pets_all',
      json: { pet_type: 'dog', bark: true, breed: 'Dingo' },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '', code: 'oneOf' }] },
    differs: {
      reason: 'Both branches match. EOV rejects the unmapped discriminator.',
      eov: { status: 400, issues: [{ in: 'body', path: '/pet_type', code: 'discriminator' }] },
    },
  },
  {
    id: 'schema.all-dog',
    from: 'one.of.2.spec.ts › oneOf with discriminator › /pets_all › should return 200 for Dog',
    spec: 'eov/resources/one.of.2.yaml',
    request: {
      method: 'POST',
      url: '/v1/pets_all',
      json: { pet_type: 'Dog', bark: true, breed: 'Dingo' },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '', code: 'oneOf' }] },
    differs: {
      reason: 'Both branches match. EOV selects a branch by discriminator.',
      eov: { status: 200, validated: { body: { pet_type: 'Dog', bark: true, breed: 'Dingo' } } },
    },
  },
  {
    id: 'schema.all-cat',
    from: 'one.of.2.spec.ts › oneOf with discriminator › /pets_all › should return 200 for Cat',
    spec: 'eov/resources/one.of.2.yaml',
    request: {
      method: 'POST',
      url: '/v1/pets_all',
      json: { pet_type: 'Cat', hunts: true, age: 3 },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '', code: 'oneOf' }] },
    differs: {
      reason: 'Both branches match. EOV selects a branch by discriminator.',
      eov: { status: 200, validated: { body: { pet_type: 'Cat', hunts: true, age: 3 } } },
    },
  },
  {
    id: 'schema.create-screen',
    from: 'discriminator.spec.ts › Operation discriminator › /operations › should return 204 for valid ${name} operation',
    spec: 'eov/resources/discriminator.yaml',
    eovDiscriminator: true,
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      method: 'POST',
      url: '/v1/operations',
      json: {
        operations: [
          {
            type: 'create_screen',
            data: {
              key: 'test_screen',
              titleTranslationKey: 'screen.test.title',
              type: 'normal',
              step: 'step1',
            },
          },
        ],
      },
    },
    respond: { status: 204 },
    expect: { status: 204 },
  },
  {
    id: 'schema.update-screen',
    from: 'discriminator.spec.ts › Operation discriminator › /operations › should return 204 for valid ${name} operation',
    spec: 'eov/resources/discriminator.yaml',
    eovDiscriminator: true,
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      method: 'POST',
      url: '/v1/operations',
      json: {
        operations: [
          {
            type: 'update_screen',
            data: {
              id: '550e8400-e29b-41d4-a716-446655440000',
              props: {
                key: 'updated_screen',
                titleTranslationKey: 'screen.updated.title',
                type: 'intermediate',
                step: 'step2',
              },
            },
          },
        ],
      },
    },
    respond: { status: 204 },
    expect: { status: 204 },
  },
  {
    id: 'schema.create-question',
    from: 'discriminator.spec.ts › Operation discriminator › /operations › should return 204 for valid ${name} operation',
    spec: 'eov/resources/discriminator.yaml',
    eovDiscriminator: true,
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      method: 'POST',
      url: '/v1/operations',
      json: {
        operations: [
          {
            type: 'create_question',
            data: {
              key: 'test_question',
              titleTranslationKey: 'question.test.title',
              uiElementType: 'input',
              valueType: 'string',
            },
          },
        ],
      },
    },
    respond: { status: 204 },
    expect: { status: 204 },
  },
  {
    id: 'schema.update-question',
    from: 'discriminator.spec.ts › Operation discriminator › /operations › should return 204 for valid ${name} operation',
    spec: 'eov/resources/discriminator.yaml',
    eovDiscriminator: true,
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      method: 'POST',
      url: '/v1/operations',
      json: {
        operations: [
          {
            type: 'update_question',
            data: {
              id: '550e8400-e29b-41d4-a716-446655440000',
              props: {
                key: 'updated_question',
                titleTranslationKey: 'question.updated.title',
                uiElementType: 'checkbox',
                valueType: 'boolean',
              },
            },
          },
        ],
      },
    },
    respond: { status: 204 },
    expect: { status: 204 },
  },
  {
    id: 'schema.unknown-operation',
    from: 'discriminator.spec.ts › Operation discriminator › /operations › should return 400 for invalid discriminator type',
    spec: 'eov/resources/discriminator.yaml',
    eovDiscriminator: true,
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      method: 'POST',
      url: '/v1/operations',
      json: {
        operations: [
          {
            type: 'invalid_operation',
            data: { key: 'test', titleTranslationKey: 'test', type: 'normal', step: 'step1' },
          },
        ],
      },
    },
    expect: {
      status: 400,
      issues: [
        { in: 'body', path: '/operations/0', code: 'oneOf' },
        { in: 'body', path: '/operations/0/data/key', code: 'additionalProperties' },
        { in: 'body', path: '/operations/0/data/key', code: 'additionalProperties' },
        { in: 'body', path: '/operations/0/data/step', code: 'additionalProperties' },
        { in: 'body', path: '/operations/0/data/step', code: 'additionalProperties' },
        {
          in: 'body',
          path: '/operations/0/data/titleTranslationKey',
          code: 'additionalProperties',
        },
        {
          in: 'body',
          path: '/operations/0/data/titleTranslationKey',
          code: 'additionalProperties',
        },
        { in: 'body', path: '/operations/0/data/type', code: 'additionalProperties' },
        { in: 'body', path: '/operations/0/data/type', code: 'additionalProperties' },
        { in: 'body', path: '/operations/0/data/uiElementType', code: 'required' },
        { in: 'body', path: '/operations/0/data/valueType', code: 'required' },
        { in: 'body', path: '/operations/0/type', code: 'enum' },
        { in: 'body', path: '/operations/0/type', code: 'enum' },
        { in: 'body', path: '/operations/0/type', code: 'enum' },
        { in: 'body', path: '/operations/0/type', code: 'enum' },
      ],
    },
    differs: {
      reason:
        'With collectAllIssues, every failing branch contributes issues. EOV uses the discriminator to skip branches.',
      eov: { status: 400, issues: [{ in: 'body', path: '/operations/0', code: 'discriminator' }] },
    },
  },
  {
    id: 'schema.missing-screen-fields',
    from: 'discriminator.spec.ts › Operation discriminator › /operations › should return 400 for create_screen operation with missing required fields',
    spec: 'eov/resources/discriminator.yaml',
    eovDiscriminator: true,
    options: { validateRequests: { collectAllIssues: true } },
    request: {
      method: 'POST',
      url: '/v1/operations',
      json: { operations: [{ type: 'create_screen', data: { key: 'test_screen' } }] },
    },
    expect: {
      status: 400,
      issues: [
        { in: 'body', path: '/operations/0', code: 'oneOf' },
        { in: 'body', path: '/operations/0/data/key', code: 'additionalProperties' },
        { in: 'body', path: '/operations/0/data/key', code: 'additionalProperties' },
        { in: 'body', path: '/operations/0/data/uiElementType', code: 'required' },
        { in: 'body', path: '/operations/0/data/valueType', code: 'required' },
        { in: 'body', path: '/operations/0/data/step', code: 'required' },
        { in: 'body', path: '/operations/0/data/titleTranslationKey', code: 'required' },
        { in: 'body', path: '/operations/0/data/titleTranslationKey', code: 'required' },
        { in: 'body', path: '/operations/0/data/type', code: 'required' },
        { in: 'body', path: '/operations/0/type', code: 'enum' },
        { in: 'body', path: '/operations/0/type', code: 'enum' },
        { in: 'body', path: '/operations/0/type', code: 'enum' },
      ],
    },
    differs: {
      reason:
        'With collectAllIssues, every failing branch contributes issues. EOV uses the discriminator to skip branches.',
      eov: {
        status: 400,
        issues: [
          { in: 'body', path: '/operations/0/data/titleTranslationKey', code: 'required' },
          { in: 'body', path: '/operations/0/data/type', code: 'required' },
          { in: 'body', path: '/operations/0/data/step', code: 'required' },
        ],
      },
    },
  },
  {
    id: 'schema.float-negative',
    from: 'formats.spec.ts › path params › should handle float type with negative',
    spec: 'eov/resources/formats.yaml',
    options: { customFormats },
    request: { method: 'GET', url: '/v1/fees?id=10&amount=-10' },
    expect: { status: 200, validated: { query: { id: 10, amount: -10 } } },
  },
  {
    id: 'schema.float-zero',
    from: 'formats.spec.ts › path params › should handle float type with 0 value',
    spec: 'eov/resources/formats.yaml',
    options: { customFormats },
    request: { method: 'GET', url: '/v1/fees?id=10&amount=0' },
    expect: { status: 200, validated: { query: { id: 10, amount: 0 } } },
  },
  {
    id: 'schema.float-positive',
    from: 'formats.spec.ts › path params › should handle float type with positive value',
    spec: 'eov/resources/formats.yaml',
    options: { customFormats },
    request: { method: 'GET', url: '/v1/fees?id=10&amount=10' },
    expect: { status: 200, validated: { query: { id: 10, amount: 10 } } },
  },
  {
    id: 'schema.three-digits',
    from: 'formats.spec.ts › path params › should require the query parameter number_id has 3 digits',
    spec: 'eov/resources/formats.yaml',
    options: { customFormats },
    request: { method: 'GET', url: '/v1/formats/1?number_id=3342' },
    expect: { status: 400, issues: [{ in: 'query', path: '/number_id', code: 'format' }] },
  },
  {
    id: 'schema.three-letters-query',
    from: 'formats.spec.ts › path params › should require the query parameter string_id has 3 letters',
    spec: 'eov/resources/formats.yaml',
    options: { customFormats },
    request: { method: 'GET', url: '/v1/formats/1?string_id=123' },
    expect: { status: 400, issues: [{ in: 'query', path: '/string_id', code: 'format' }] },
  },
  {
    id: 'schema.three-letters-body',
    from: 'formats.spec.ts › path params › should require the query parameter string_id has 3 letters (2)',
    spec: 'eov/resources/formats.yaml',
    options: { customFormats },
    request: { method: 'POST', url: '/v1/formats/1', json: { string_id: '12' } },
    expect: { status: 400, issues: [{ in: 'body', path: '/string_id', code: 'format' }] },
  },
  {
    id: 'schema.three-letters-valid',
    from: 'formats.spec.ts › path params › should return success if the query parameter string_id has 3 letters',
    spec: 'eov/resources/formats.yaml',
    options: { customFormats },
    request: { method: 'POST', url: '/v1/formats/1', json: { string_id: 'abc' } },
    expect: { status: 200 },
  },
  {
    id: 'schema.fast-invalid-month',
    from: 'datetime.validation.spec.ts › datetime.validation › should return 200 if testDateTimeProperty is provided with invalid, but correctly formatted date time and default validation is enabled (past compatibility)',
    spec: 'eov/resources/datetime.validation.yaml',
    options: { validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/date-time-validation',
      json: invalidMonth,
    },
    respond: { body: invalidMonth },
    expect: {
      status: 200,
      body: invalidMonth,
      validated: { body: invalidMonth },
    },
  },
  {
    id: 'schema.fast-malformed',
    from: 'datetime.validation.spec.ts › datetime.validation › should return 400 if testDateTimeProperty is provided with incorrectly formatted date time and default validation enabled (past compatibility)',
    spec: 'eov/resources/datetime.validation.yaml',
    options: { validateResponses: true },
    request: {
      method: 'POST',
      url: '/v1/date-time-validation',
      json: { testDateTimeProperty: 'wrong' },
    },
    expect: {
      status: 400,
      issues: [{ in: 'body', path: '/testDateTimeProperty', code: 'format' }],
    },
  },
  {
    id: 'schema.disabled-malformed',
    from: 'datetime.validation.spec.ts › datetime.validation › should return 200 if testDateTimeProperty is provided with incorrectly formatted date time and format validation disabled',
    spec: 'eov/resources/datetime.validation.yaml',
    options: { validateResponses: true, validateFormats: false },
    request: {
      method: 'POST',
      url: '/v1/date-time-validation',
      json: malformedDate,
    },
    respond: { body: malformedDate },
    expect: {
      status: 200,
      body: malformedDate,
      validated: { body: malformedDate },
    },
  },
  {
    id: 'schema.full-valid',
    from: 'datetime.validation.spec.ts › datetime.validation › should return 200 if testDateTimeProperty is provided with valid date time and full validation enabled',
    spec: 'eov/resources/datetime.validation.yaml',
    options: { validateResponses: true, validateFormats: 'full' },
    request: {
      method: 'POST',
      url: '/v1/date-time-validation',
      json: validDate,
    },
    respond: { body: validDate },
    expect: {
      status: 200,
      body: validDate,
      validated: { body: validDate },
    },
  },
  {
    id: 'schema.full-invalid-month',
    from: 'datetime.validation.spec.ts › datetime.validation › should return 400 if testDateTimeProperty is provided with invalid date time and full validation enabled',
    spec: 'eov/resources/datetime.validation.yaml',
    options: { validateResponses: true, validateFormats: 'full' },
    request: {
      method: 'POST',
      url: '/v1/date-time-validation',
      json: invalidMonth,
    },
    expect: {
      status: 400,
      issues: [{ in: 'body', path: '/testDateTimeProperty', code: 'format' }],
    },
  },
  {
    id: 'schema.unknown-format',
    from: 'unknown.formats.spec.ts › express-openapi-validator › should return 200 for valid request with unknown format',
    spec: 'eov/resources/unknown.formats.yaml',
    options: { customFormats: { hypertext: () => true } },
    request: {
      method: 'POST',
      url: '/v1/persons',
      json: { id: 10, name: 'henry', hypertext: '<p>hello</p>' },
    },
    expect: { status: 200 },
  },
  {
    id: 'schema.extension-keywords',
    from: 'unknown.keywords.spec.ts › Unknown x- keywords › should return 200 for valid request with unknown x- keywords',
    spec: 'eov/resources/unknown.keywords.yaml',
    request: { method: 'POST', url: '/v1/persons', json: { id: 10, name: 'jacob' } },
    expect: { status: 200 },
  },
  {
    id: 'schema.null-response',
    from: 'openapi_3.1/type_null.spec.ts › type null support - OpenAPI 3.1 › should support an API with types set to null',
    spec: 'eov/openapi_3.1/resources/type_null.yaml',
    options: { validateResponses: true },
    request: { method: 'GET', url: '/v1/entity' },
    respond: { body: { property: null } },
    expect: { status: 200, body: { property: null } },
  },
  {
    id: 'schema.unevaluated-property',
    from: 'openapi_3.1/unevaluated_properties.spec.ts › Unevaluated Properties in requests › should reject request body with unevaluated properties',
    spec: 'eov/openapi_3.1/resources/unevaluated_properties.yaml',
    request: {
      method: 'POST',
      url: '/v1/entity',
      json: { request: '123', additionalProperty: '321' },
    },
    expect: {
      status: 400,
      issues: [{ in: 'body', path: '/additionalProperty', code: 'unevaluatedProperties' }],
    },
  },
  {
    id: 'schema.evaluated-property',
    from: 'openapi_3.1/unevaluated_properties.spec.ts › Unevaluated Properties in requests › should accept request body without unevaluated properties',
    spec: 'eov/openapi_3.1/resources/unevaluated_properties.yaml',
    request: { method: 'POST', url: '/v1/entity', json: { request: '123' } },
    respond: { status: 204 },
    expect: { status: 204 },
  },
];
