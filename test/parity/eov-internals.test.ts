import { fileURLToPath } from 'node:url';

import { error } from 'express-openapi-validator';
import { AjvOptions } from 'express-openapi-validator/dist/framework/ajv/options.js';
import { OpenApiSpecLoader } from 'express-openapi-validator/dist/framework/openapi.spec.loader.js';
import {
  HttpError,
  type NormalizedOpenApiValidatorOpts,
} from 'express-openapi-validator/dist/framework/types.js';
import { SchemaPreprocessor } from 'express-openapi-validator/dist/middlewares/parsers/schema.preprocessor.js';
import { it, expect } from 'vitest';

import {
  httpErrors,
  schemaChecks,
  codecChecks,
  discriminators,
  examples,
} from '../cases/eov-internals.ts';
import { fixtureUrl, prop } from './helpers.ts';

const options: NormalizedOpenApiValidatorOpts = {
  apiSpec: fileURLToPath(fixtureUrl('eov/resources/openapi.yaml')),
  validateApiSpec: true,
  validateRequests: {},
  validateResponses: {},
  validateSecurity: false,
  fileUploader: {},
  $refParser: { mode: 'bundle' },
  operationHandlers: false,
  formats: {},
  validateFormats: true,
  serDes: [],
};

it.each(httpErrors)('$from', ({ name, status }) => {
  const Type = error[name];
  const detail = { path: '/test', message: 'failed', status };
  expect(new Type(detail)).toBeInstanceOf(Type);
  expect(HttpError.create(detail)).toBeInstanceOf(Type);
});
it.each(schemaChecks)('$from', ({ stage }) => {
  expect(new AjvOptions(options)[stage].validateSchema).toBe(false);
});
it.each(codecChecks)('$from', ({ directions }) => {
  const serDes = directions.map((direction) => ({
    format: 'custom',
    ...(direction !== 'serialize' && { deserialize: () => 'decoded' }),
    ...(direction !== 'deserialize' && { serialize: () => 'encoded' }),
  }));
  const codec = new AjvOptions({ ...options, serDes }).preprocessor.serDesMap?.custom;
  expect(codec).toBeDefined();
  expect(typeof codec?.serialize).toBe(
    directions.length === 1 && directions[0] === 'deserialize' ? 'undefined' : 'function',
  );
  expect(typeof codec?.deserialize).toBe(
    directions.length === 1 && directions[0] === 'serialize' ? 'undefined' : 'function',
  );
});
it.each(discriminators)('$from', ({ value }) => {
  expect(
    new AjvOptions({
      ...options,
      validateRequests: value === undefined ? {} : { discriminator: value },
    }).request.discriminator,
  ).toBe(value);
});
it.each(examples)('$from', async ({ part }) => {
  const spec = await new OpenApiSpecLoader({
    apiDoc: fileURLToPath(fixtureUrl('eov/resources/openapi.yaml')),
    validateApiSpec: true,
    $refParser: options.$refParser,
  }).load();
  const ajv = new AjvOptions(options);
  const { apiDoc } = new SchemaPreprocessor(
    spec.apiDoc,
    ajv.preprocessor,
    ajv.response,
  ).preProcess();
  const pets = apiDoc.paths?.['/pets']?.get;
  const limit = pets?.parameters?.find((p) => prop(p, 'name') === 'limit');
  const contents = Object.values(pets?.responses ?? {}).map((response) =>
    prop(prop(response, 'content'), 'application/json'),
  );
  const targets =
    part === 'components'
      ? [apiDoc.components]
      : part === 'request'
        ? [limit, prop(limit, 'schema')]
        : contents.flatMap((content) => [content, prop(content, 'schema')]);
  expect(targets.length).toBeGreaterThan(0);
  for (const target of targets) {
    expect(target).toBeDefined();
    expect(target).not.toHaveProperty(part === 'components' ? 'examples' : 'example');
  }
});
