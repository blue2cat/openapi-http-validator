import { fileURLToPath } from 'node:url';

import type { Request } from 'express';
import { middleware, resolvers } from 'express-openapi-validator';

import type { RequestOptions, ResponseOptions } from '../../../src/index.ts';
import type { Case } from '../../cases/types.ts';
import { fixtureUrl, isRecord } from '../helpers.ts';
import { translateEovError } from './eov-errors.ts';
import type { Adapter, AdapterInput } from './express-app.ts';

type EovOptions = Parameters<typeof middleware>[0];

interface EovRequest extends Request {
  openapi?: { openApiRoute: string; pathParams: Record<string, unknown> };
}

export function createEovAdapter({
  testCase: c,
  document,
  uploads,
  onResponseError,
}: AdapterInput): Adapter {
  const setup = c.express ?? {};
  let schemeUsed: object | undefined;
  const layers = middleware({
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fixture is checked by EOV at startup
    apiSpec: (document ?? fileURLToPath(fixtureUrl(c.spec))) as EovOptions['apiSpec'],
    ...(setup.uploadedFile && {
      fileUploader: {
        fileFilter(_req, { fieldname, originalname }, done) {
          uploads.push({ fieldname, originalname });
          done(null, true);
        },
      },
    }),
    ...toEovOptions(c.options, c.eovDiscriminator, (scheme) => {
      schemeUsed = scheme;
    }),
    ...(setup.useRequestUrl !== undefined && { useRequestUrl: setup.useRequestUrl }),
    ...(setup.fileUploader === false && { fileUploader: false }),
    ...(setup.operationHandlers && {
      operationHandlers:
        setup.operationHandlers === 'module'
          ? {
              basePath: fileURLToPath(fixtureUrl('operations/routes')),
              resolver: resolvers.modulePathResolver,
            }
          : fileURLToPath(fixtureUrl('operations')),
    }),
    ...(setup.onResponseError && {
      validateResponses: {
        onError(err, body, req) {
          onResponseError(err, body, req.query);
        },
      },
    }),
  });
  return {
    layers,
    issues(error) {
      return translateEovError(error, schemeUsed);
    },
    observe(req) {
      const { openapi } = req as EovRequest;
      const cookies: unknown = req.cookies;
      const body: unknown = req.body;
      const route = openapi?.openApiRoute;
      const validated = {
        path: openapi?.pathParams ?? {},
        query: req.query,
        headers: req.headers,
        cookies: isRecord(cookies) ? cookies : {},
        body,
      };

      return { route, validated };
    },
  };
}

// Unmapped options throw rather than being dropped. Build fresh objects: EOV
// writes defaults into its options, and the core runner deep-froze the case's.
function toEovOptions(
  options: Case['options'] = {},
  discriminator?: boolean,
  onScheme?: (scheme: object) => void,
): Omit<EovOptions, 'apiSpec'> {
  const {
    validateSpec,
    customFormats: formats,
    validateFormats,
    validateRequests: requests,
    validateResponses: responses,
    validateSecurity: security,
    serDes,
    ignorePaths,
    ignoreUndocumented,
    wildcardPaths,
    ...rest
  } = options;
  const unmapped = Object.keys(rest);
  if (unmapped.length > 0) notMapped(unmapped.join(', '));
  if (wildcardPaths === false) throw new Error('EOV always matches wildcard paths');
  const result: Omit<EovOptions, 'apiSpec'> = {};
  if (validateSpec !== undefined) result.validateApiSpec = validateSpec;
  if (typeof validateFormats === 'string') {
    result.validateFormats = true;
    result.ajvFormats = { mode: validateFormats };
  } else if (validateFormats !== undefined) {
    result.validateFormats = validateFormats;
  }
  if (serDes) result.serDes = serDes.map((entry) => Object.assign({}, entry));
  if (formats) result.formats = { ...formats };
  if (requests !== undefined) {
    result.validateRequests =
      typeof requests === 'object' ? toEovRequestOptions(requests, discriminator) : requests;
  }
  if (responses !== undefined) {
    result.validateResponses =
      typeof responses === 'object' ? toEovResponseOptions(responses) : responses;
  }
  if (typeof security === 'object') {
    const handlers: Record<
      string,
      (req: Request, scopes: string[], scheme: object) => boolean | Promise<boolean>
    > = {};
    for (const [name, handler] of Object.entries(security.handlers ?? {})) {
      handlers[name] = (req, scopes, scheme) => {
        onScheme?.(scheme);
        const query = new URL(req.originalUrl, 'http://localhost').search.slice(1);
        return handler({
          name,
          scopes,
          scheme: { ...scheme },
          context: req,
          request: {
            method: req.method,
            path: req.path,
            ...(query && { query }),
            headers: req.headers,
          },
        });
      };
    }
    result.validateSecurity = { handlers };
  } else if (security !== undefined) result.validateSecurity = security;
  if (ignorePaths !== undefined) result.ignorePaths = ignorePaths;
  if (ignoreUndocumented !== undefined) result.ignoreUndocumented = ignoreUndocumented;
  return result;
}

function toEovRequestOptions(
  options: RequestOptions,
  discriminator?: boolean,
): NonNullable<EovOptions['validateRequests']> {
  const { coerceBody, collectAllIssues, removeAdditionalProperties, ...rest } = options;
  return {
    ...rest,
    ...(discriminator !== undefined && { discriminator }),
    ...(collectAllIssues !== undefined && { allErrors: collectAllIssues }),
    ...(removeAdditionalProperties !== undefined && {
      removeAdditional: removeAdditionalProperties,
    }),
    ...(coerceBody !== undefined && { coerceTypes: coerceBody }),
  };
}

function toEovResponseOptions(
  options: ResponseOptions,
): NonNullable<EovOptions['validateResponses']> {
  const { coerceBody, collectAllIssues, removeAdditionalProperties, ...rest } = options;
  return {
    ...rest,
    ...(collectAllIssues !== undefined && { allErrors: collectAllIssues }),
    ...(removeAdditionalProperties !== undefined && {
      removeAdditional: removeAdditionalProperties,
    }),
    ...(coerceBody !== undefined && { coerceTypes: coerceBody }),
  };
}

function notMapped(names: string): never {
  throw new Error(`The EOV runner can't map ${names} yet`);
}
