import type { loadDocuments } from './documents/load.ts';
import { loadSource, type Source } from './documents/source.ts';
import { ValidationError } from './errors.ts';
import { compileOperations } from './operations.ts';
import { validateOptions } from './options.ts';
import { compileRequests } from './requests.ts';
import { compileResponses, type PreparedResponse } from './responses.ts';
import { compileRouter } from './routing/router.ts';
import { checkSchema } from './schema/compiler.ts';
import { compileSecurity, type CompileFallback } from './security.ts';
import type {
  HttpResponse,
  Operation,
  OpenApiDocument,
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

export interface Exchange {
  validator: Validator;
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
      const error = new ValidationError(400, [
        { in: 'path', path: '', code: 'malformed_uri', message: 'Malformed path parameter' },
      ]);
      return { kind: 'invalid', error } as const;
    }
  }

  const prepareResponse: Exchange['prepareResponse'] = (operation, response, hasBody) => {
    const { prepared } = operations.resolveOperation(operation);
    if (!prepared.response) {
      throw new TypeError('Response validation is disabled');
    }

    return prepared.response(response, hasBody);
  };

  const validator: Validator = {
    match(method, path) {
      const result = matchOperation(method, path);
      if (result.kind === 'skipped') {
        return result;
      }

      if (result.kind === 'invalid') {
        const { error } = result;
        if ('allow' in result && result.allow) {
          return { kind: 'method_not_allowed', allow: result.allow };
        }

        if (error.status === 404) {
          return { kind: 'not_found' };
        }

        return { kind: 'malformed_path', error };
      }

      const { compiled, basePath, pathParams } = result;
      return { kind: 'matched', operation: compiled.operation, basePath, pathParams };
    },

    async validateRequest(request, call) {
      const { method, path } = request;
      const result = matchOperation(method, path);
      if (result.kind === 'skipped') {
        return result;
      }

      if (result.kind === 'invalid') {
        return { kind: 'invalid', operation: undefined, error: result.error };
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

      return prepared.request(request, result, basePath, call?.readBody);
    },

    validateResponse(operation, response) {
      const { body } = response;
      const result = prepareResponse(operation, response, body !== undefined);
      return result.kind === 'body' ? result.validateBody(body) : result;
    },
  };
  return { validator, prepareResponse };
}

function prepareOperations(
  documents: Source,
  options: ValidatorOptions,
  compileFallback?: CompileFallback,
) {
  const { requests, responses } = options;
  if (requests !== false || responses) {
    for (const entry of documents.schemaEntries) {
      checkSchema(entry);
    }
  }
  const request = requests === false ? undefined : compileRequests(documents, options);
  const response = responses ? compileResponses(documents, options) : undefined;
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
