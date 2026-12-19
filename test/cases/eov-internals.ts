export const httpErrors = [
  {
    from: 'httperror.spec.ts › express-openapi-validator › should be an instance of BadRequest',
    name: 'BadRequest',
    status: 400,
  },
  {
    from: 'httperror.spec.ts › express-openapi-validator › should be an instance of InternalServerError',
    name: 'InternalServerError',
    status: 500,
  },
  {
    from: 'httperror.spec.ts › express-openapi-validator › should be an instance of UnsupportedMediaType',
    name: 'UnsupportedMediaType',
    status: 415,
  },
  {
    from: 'httperror.spec.ts › express-openapi-validator › should be an instance of RequestEntityTooLarge',
    name: 'RequestEntityTooLarge',
    status: 413,
  },
  {
    from: 'httperror.spec.ts › express-openapi-validator › should be an instance of MethodNotAllowed',
    name: 'MethodNotAllowed',
    status: 405,
  },
  {
    from: 'httperror.spec.ts › express-openapi-validator › should be an instance of NotFound',
    name: 'NotFound',
    status: 404,
  },
  {
    from: 'httperror.spec.ts › express-openapi-validator › should be an instance of Unauthorized',
    name: 'Unauthorized',
    status: 401,
  },
  {
    from: 'httperror.spec.ts › express-openapi-validator › should be an instance of Forbidden',
    name: 'Forbidden',
    status: 403,
  },
] as const;
export const schemaChecks = [
  {
    from: 'ajv.options.spec.ts › AjvOptions › should not validate schema for requests since schema is validated on startup',
    stage: 'request',
  },
  {
    from: 'ajv.options.spec.ts › AjvOptions › should not validate schema for response since schema is validated on startup',
    stage: 'response',
  },
  {
    from: 'ajv.options.spec.ts › AjvOptions › should not validate schema for preprocessor since schema is validated on startup',
    stage: 'preprocessor',
  },
  {
    from: 'ajv.options.spec.ts › AjvOptions › should not validate schema for multipart since schema is validated on startup',
    stage: 'multipart',
  },
] as const;
export const codecChecks = [
  {
    from: 'ajv.options.spec.ts › AjvOptions › should set serdes deserialize',
    directions: ['deserialize'],
  },
  {
    from: 'ajv.options.spec.ts › AjvOptions › should set serdes serialize',
    directions: ['serialize'],
  },
  {
    from: 'ajv.options.spec.ts › AjvOptions › should set serdes serialize and deserialize',
    directions: ['both'],
  },
  {
    from: 'ajv.options.spec.ts › AjvOptions › should set serdes serialize and deserialize separately',
    directions: ['deserialize', 'serialize'],
  },
] as const;
export const discriminators = [
  {
    from: 'ajv.options.spec.ts › AjvOptions › should handle discriminator parameter when not specified (undefined by default)',
    value: undefined,
  },
  {
    from: 'ajv.options.spec.ts › AjvOptions › should set discriminator to true when specified',
    value: true,
  },
  {
    from: 'ajv.options.spec.ts › AjvOptions › should set discriminator to false when specified',
    value: false,
  },
] as const;
export const examples = [
  {
    from: 'example.removal.spec.ts › SchemaPreprocessor example removal › should remove example properties from the GET /pets API request document',
    part: 'request',
  },
  {
    from: 'example.removal.spec.ts › SchemaPreprocessor example removal › should remove example properties from the GET /pets API response document',
    part: 'response',
  },
  {
    from: 'example.removal.spec.ts › SchemaPreprocessor example removal › should remove example properties components:',
    part: 'components',
  },
] as const;
export const internalCases = [
  ...httpErrors,
  ...schemaChecks,
  ...codecChecks,
  ...discriminators,
  ...examples,
];
