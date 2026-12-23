import type { Source } from './documents/source.ts';
import { ValidationError, type ValidationIssue } from './errors.ts';
import { normalizeHeaders } from './http/headers.ts';
import type { OperationDeclarations } from './operations.ts';
import { compileParameterChecks } from './parameters/compile-checks.ts';
import { createParameterCompiler } from './parameters/compile.ts';
import { type PathOrHeaderCheck, validateParameters } from './parameters/path-and-header.ts';
import { compileCookies, compileQuery } from './parameters/query-and-cookie.ts';
import { compileRequestBody, type RequestBody } from './request-body.ts';
import { createCompiler } from './schema/compiler.ts';
import { resolveSchemaPolicies } from './schema/policy.ts';
import { collectApiKeyNames } from './security.ts';
import type {
  HeaderValues,
  HttpRequest,
  Operation,
  RequestOptions,
  RequestResult,
  RequestValues,
  ValidateRequestOptions,
  ValidatorOptions,
} from './types.ts';

type ValidateRequest = (
  request: HttpRequest,
  captures: PathCaptures,
  basePath: string,
  readBody: ValidateRequestOptions['readBody'],
) => Promise<RequestResult>;

interface PathCaptures {
  readonly rawParams: Readonly<Record<string, string>>;
  readonly pathParams: Readonly<Record<string, string>>;
}

export function compileRequests(
  documents: Source,
  options: ValidatorOptions,
): (declarations: OperationDeclarations) => ValidateRequest {
  const settings = typeof options.validateRequests === 'object' ? options.validateRequests : {};
  const policies = resolveSchemaPolicies(documents, options, 'request');
  const { allErrors } = policies;
  const compileParameterValue = createParameterCompiler(documents, policies);
  const compileBodySchema = createCompiler(documents, policies.body);

  return function prepare(declarations) {
    const { operation, parameters, security } = declarations;
    const checks = compileParameterChecks(parameters, compileParameterValue);
    const body = compileRequestBody(declarations, compileBodySchema);
    const apiKeys = collectApiKeyNames(security);
    const allowUnknown = allowsUnknownQuery(operation, settings);

    return compileRequest({
      operation,
      pathChecks: checks.path,
      headerChecks: checks.header,
      validateCookies: compileCookies(checks.cookie, apiKeys.cookie, allErrors),
      validateQuery: compileQuery(checks.query, apiKeys.query, { allowUnknown, allErrors }),
      body,
      allErrors,
    });
  };
}

// The EOV extension applies on every adapter and in direct core use.
function allowsUnknownQuery({ definition }: Operation, settings: RequestOptions): boolean {
  const override = definition['x-eov-allow-unknown-query-parameters'];
  const allowUnknown = override ?? settings.allowUnknownQueryParameters;
  return allowUnknown === true;
}

interface RequestChecks {
  readonly operation: Operation;
  readonly pathChecks: ReadonlyMap<string, PathOrHeaderCheck>;
  readonly headerChecks: ReadonlyMap<string, PathOrHeaderCheck>;
  readonly validateQuery: ReturnType<typeof compileQuery>;
  readonly validateCookies: ReturnType<typeof compileCookies>;
  readonly body: RequestBody;
  readonly allErrors: boolean;
}

function compileRequest(checks: RequestChecks): ValidateRequest {
  const { operation, body } = checks;

  function invalid(error: ValidationError): RequestResult {
    return { kind: 'invalid', operation, error };
  }

  return async function validateRequest(request, captures, basePath, readBody) {
    const headers = normalizeHeaders(request);
    const input = await body.read(request.body, headers['content-type'], readBody);
    if (!input.ok) {
      return invalid(input.error);
    }

    const issues: ValidationIssue[] = [];
    const parameters = validateRequestParameters(checks, { request, headers, captures }, issues);
    if (!parameters) {
      return invalid(new ValidationError(400, issues));
    }

    const value = input.validate(issues);
    if (issues.length) {
      return invalid(new ValidationError(400, issues));
    }

    return { kind: 'valid', operation, basePath, values: { ...parameters, body: value } };
  };
}

interface ParameterInput {
  readonly request: HttpRequest;
  readonly headers: HeaderValues;
  readonly captures: PathCaptures;
}

/** Returns undefined when an issue should stop validation. */
function validateRequestParameters(
  checks: RequestChecks,
  { request, headers: raw, captures }: ParameterInput,
  issues: ValidationIssue[],
): Omit<RequestValues, 'body'> | undefined {
  const { pathChecks, headerChecks, allErrors } = checks;

  const path = validateParameters(
    {
      location: 'path',
      checks: pathChecks,
      raw: captures.rawParams,
      decoded: captures.pathParams,
      allErrors,
    },
    issues,
  );
  if (issues.length && !allErrors) {
    return undefined;
  }

  const query = checks.validateQuery(request.query, issues);
  if (issues.length && !allErrors) {
    return undefined;
  }

  const headers = validateParameters(
    { location: 'header', checks: headerChecks, raw, allErrors },
    issues,
  );
  if (issues.length && !allErrors) {
    return undefined;
  }

  const cookies = checks.validateCookies(request.cookies, raw.cookie, issues);
  if (issues.length && !allErrors) {
    return undefined;
  }

  return { path, query, headers, cookies };
}
