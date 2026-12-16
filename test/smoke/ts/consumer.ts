import { ValidationError, isValidationError, type ValidationIssue } from 'oapi-validator';
import * as express from 'oapi-validator/express';
import * as fetchAdapter from 'oapi-validator/fetch';
import * as hono from 'oapi-validator/hono';

const issue: ValidationIssue = {
  in: 'query',
  path: '/limit',
  code: 'type',
  message: 'must be integer',
};
const err: unknown = new ValidationError(400, [issue]);
if (isValidationError(err)) {
  const status: number = err.status;
  const first: ValidationIssue | undefined = err.issues[0];
  void status;
  void first;
}
void express;
void fetchAdapter;
void hono;
