import type { loadDocuments } from './documents/load.ts';
import { loadSource, type Source } from './documents/source.ts';
import { compileOperations } from './operations.ts';
import { validateOptions } from './options.ts';
import type { BodyReader } from './request-body.ts';
import { compileRequests } from './requests.ts';
import { compileResponses, type PreparedResponse } from './responses.ts';
import { createRoutingError } from './routing/errors.ts';
import { compileRouter } from './routing/router.ts';
import { checkSchema } from './schema/compiler.ts';
import { compileSecurity, type CompileFallback } from './security.ts';
import type {
  HttpRequest,
  HttpResponse,
  Operation,
  OpenApiDocument,
  RequestResult,
  ValidateRequestOptions,
  Validator,
  ValidatorOptions,
} from './types.ts';

/** Checks an OpenAPI document and compiles its routes and request validators at startup. */
export async function createValidator(
  spec: OpenApiDocument,
  options: ValidatorOptions = {},
): Promise<Validator> {
  return compileValidator(spec, options);
}

interface AdapterOptions {
  readonly compileFallback?: CompileFallback;
  readonly loadDocuments?: typeof loadDocuments;
}

export async function compileValidator(
  spec: OpenApiDocument,
  options: ValidatorOptions,
  adapter?: AdapterOptions,
): Promise<Validator> {
  const { validator } = await compileExchange(spec, options, adapter);
  return validator;
}

type ExchangeRequestOptions = ValidateRequestOptions & BodyReader;

export interface Exchange {
  readonly operations: readonly Operation[];
  validator: Validator;
  validateRequest(request: HttpRequest, call?: ExchangeRequestOptions): Promise<RequestResult>;
  prepareResponse(
    operation: Operation,
    response: Pick<HttpResponse, 'status' | 'headers'>,
    hasBody: boolean,
  ): PreparedResponse;
}

export async function compileExchange(
  spec: OpenApiDocument,
  options: ValidatorOptions,
  adapter: AdapterOptions = {},
): Promise<Exchange> {
  const settings = validateOptions(options);
  const documents = await loadSource(spec, settings, adapter.loadDocuments);
  const operations = prepareOperations(documents, settings, adapter.compileFallback);
  const route = compileRouter(operations, settings);

  function matchOperation(method: string, path: string) {
    const result = route(method, path);
    if (result.kind !== 'matched') {
      return result;
    }

    // A template delimiter can split an otherwise valid percent escape.
    try {
      const pathParams = decodePath(result.rawParams);
      return { ...result, pathParams };
    } catch {
      return { kind: 'malformed_path', message: 'Malformed path parameter' } as const;
    }
  }

  const prepareResponse: Exchange['prepareResponse'] = (operation, response, hasBody) => {
    const { prepared } = operations.resolveOperation(operation);
    if (!prepared.response) {
      throw new TypeError('Response validation is disabled');
    }

    return prepared.response(response, hasBody);
  };

  const validateRequest: Exchange['validateRequest'] = async (request, call) => {
    const { method, path } = request;
    const result = matchOperation(method, path);
    if (result.kind === 'skipped') {
      return result;
    }

    if (result.kind !== 'matched') {
      return { kind: 'invalid', operation: undefined, error: createRoutingError(result) };
    }

    const { compiled, basePath } = result;
    const { operation, prepared } = compiled;
    const error = await prepared.authenticate?.(request, call?.context);
    if (error) {
      return { kind: 'invalid', operation, error };
    }

    if (!prepared.request) {
      return { kind: 'unchecked', operation, basePath };
    }

    return prepared.request(request, result, basePath, call ?? {});
  };

  const validator: Validator = {
    match(method, path) {
      const result = matchOperation(method, path);
      if (result.kind === 'malformed_path') {
        return { kind: 'malformed_path', error: createRoutingError(result) };
      }

      if (result.kind !== 'matched') {
        return result;
      }

      const { compiled, basePath, pathParams } = result;
      return { kind: 'matched', operation: compiled.operation, basePath, pathParams };
    },

    validateRequest,

    validateResponse(operation, response) {
      const { body } = response;
      const result = prepareResponse(operation, response, body !== undefined);
      return result.kind === 'body' ? result.validateBody(body) : result;
    },
  };
  const handles = operations.entries.map(({ operation }) => operation);
  return { validator, validateRequest, prepareResponse, operations: handles };
}

function prepareOperations(
  documents: Source,
  options: ValidatorOptions,
  compileFallback?: CompileFallback,
) {
  const { validateRequests, validateResponses } = options;
  if (validateRequests !== false || validateResponses) {
    for (const entry of documents.schemaEntries) {
      checkSchema(entry);
    }
  }
  const request = validateRequests === false ? undefined : compileRequests(documents, options);
  const response = validateResponses ? compileResponses(documents, options) : undefined;
  return compileOperations(documents, (declarations) => ({
    authenticate: compileSecurity(declarations, options, compileFallback),
    request: request?.(declarations),
    response: response?.(declarations),
  }));
}

function decodePath(raw: Readonly<Record<string, string>>): Record<string, string> {
  const entries = Object.entries(raw);
  const decoded = entries.map(([name, value]) => [name, decodeURIComponent(value)] as const);
  return Object.fromEntries(decoded);
}
