import { fileURLToPath } from 'node:url';

import { middleware, type Middleware } from '../../../src/express.ts';
import {
  DocumentError,
  isValidationError,
  type OpenApiDocument,
  type RequestValues,
} from '../../../src/index.ts';
import { fixtureUrl, prop } from '../helpers.ts';
import type { Adapter, AdapterInput } from './express-app.ts';

export function createExpressAdapter({
  testCase,
  document,
  onResponseError,
}: AdapterInput): Adapter {
  const url = fixtureUrl(testCase.spec);
  const apiSpec = document === undefined ? fileURLToPath(url) : asDocument(document);
  const validate = middleware({
    apiSpec,
    ...testCase.options,
    writeBack: true,
    ...(testCase.express?.onResponseError && {
      responses: {
        onError(error, body, request) {
          onResponseError(error, body, prop(request, 'query'));
        },
      },
    }),
  });
  return {
    layers: [validate],
    issues(error) {
      if (error instanceof DocumentError) {
        return [];
      }
      if (!isValidationError(error)) {
        throw error;
      }
      return error.issues.map(({ in: location, path, code }) => ({ in: location, path, code }));
    },
    observe(req, res) {
      const validated: RequestValues | undefined = res.locals.openapi;
      const route = matchRoute(validate, req.method, req.originalUrl);
      return { validated, route };
    },
  };
}

function asDocument(document: unknown): OpenApiDocument {
  if (!isDocument(document)) {
    throw new TypeError('Expected an OpenAPI document');
  }
  return document;
}

function isDocument(document: unknown): document is OpenApiDocument {
  return typeof prop(document, 'openapi') === 'string';
}

// The adapter exposes validated values in locals. The compiled validator exposes the route.
async function matchRoute(
  validate: Middleware,
  method: string,
  url: string,
): Promise<string | undefined> {
  const validator = await validate.ready;
  const query = url.indexOf('?');
  const path = query < 0 ? url : url.slice(0, query);
  const match = validator.match(method, path);
  if (match.kind === 'matched') {
    return match.basePath + match.operation.path;
  }
  return undefined;
}
