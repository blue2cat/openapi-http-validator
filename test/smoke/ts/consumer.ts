import {
  DocumentError,
  type DocumentErrorCode,
  ValidationError,
  createValidator,
  isValidationError,
  type HttpRequest,
  type OpenApiDocument,
  type RequestResult,
  type ResponseResult,
  type RouteMatch,
  type SecurityHandler,
  type ValidationIssue,
  type Validator,
  type ValidatorOptions,
} from 'openapi-http-validator';
import * as express from 'openapi-http-validator/express';
import * as fetchAdapter from 'openapi-http-validator/fetch';
import * as hono from 'openapi-http-validator/hono';

const startupCode: DocumentErrorCode = 'invalid_document';
const startupError = new DocumentError(startupCode, 'urn:example', 'Invalid document');
void startupError;

const issue: ValidationIssue = {
  in: 'query',
  path: '/limit',
  code: 'type',
  message: 'must be integer',
};
const err: unknown = new ValidationError(405, [issue], { headers: { Allow: 'GET' } });
if (isValidationError(err)) {
  const status: number = err.status;
  const first: ValidationIssue | undefined = err.issues[0];
  const allow: string | undefined = err.headers?.['Allow'];
  void status;
  void first;
  void allow;
}

const spec: OpenApiDocument = {
  openapi: '3.1.0',
  info: { title: 'Pets', version: '1' },
  paths: {},
  'x-owner': 'team',
};
const apiKey: SecurityHandler = ({ request, scopes }) =>
  request.headers?.['x-api-key'] === 'secret' && scopes.length === 0;
const options: ValidatorOptions = {
  validateRequests: {
    coerceBody: 'array',
    removeAdditionalProperties: 'failing',
    collectAllIssues: false,
  },
  validateResponses: true,
  validateSecurity: { handlers: { apiKey } },
  ignorePaths: /^\/health$/,
  customFormats: { even: { type: 'number', validate: (n) => n % 2 === 0 } },
  validateFormats: 'full',
};

async function handle(request: HttpRequest): Promise<number> {
  const validator: Validator = await createValidator(spec, options);
  const route: RouteMatch = validator.match(request.method, request.path);
  if (route.kind === 'method_not_allowed') return route.allow.length;

  const result: RequestResult = await validator.validateRequest(request, { context: {} });
  switch (result.kind) {
    case 'valid': {
      const checked: ResponseResult = validator.validateResponse(result.operation, {
        status: 200,
        body: result.values.body,
      });
      return checked.kind === 'valid' ? 200 : checked.error.status;
    }
    case 'unchecked':
      return 200;
    case 'invalid':
      return result.error.status;
    case 'skipped':
      return result.reason === 'ignored' ? 204 : 200;
  }
}

void handle;
const ready: Promise<Validator> = express.middleware({ apiSpec: spec }).ready;
void ready;
void fetchAdapter.createMiddleware(spec);
void hono.createMiddleware(spec);
