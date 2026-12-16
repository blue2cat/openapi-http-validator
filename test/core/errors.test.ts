import { describe, expect, it } from 'vitest';

import { name, version } from '../../package.json' with { type: 'json' };
import { ValidationError, isValidationError, type ValidationIssue } from '../../src/index.ts';

const issue: ValidationIssue = {
  in: 'body',
  path: '/name',
  code: 'type',
  message: 'must be string',
};

describe('ValidationError', () => {
  it('carries status and issues', () => {
    const err = new ValidationError(400, [issue]);
    expect(err.status).toBe(400);
    expect(err.issues).toEqual([issue]);
    expect(err.name).toBe('ValidationError');
    expect(err).toBeInstanceOf(Error);
  });

  it('summarizes the first issue in its message', () => {
    expect(new ValidationError(400, [issue]).message).toBe('body/name: must be string');
    expect(new ValidationError(400, [issue, issue]).message).toBe(
      'body/name: must be string (and 1 more)',
    );
    expect(new ValidationError(400, []).message).toBe('Validation failed');
    expect(new ValidationError(400, [issue], { message: 'custom' }).message).toBe('custom');
  });

  it('carries response headers when given, such as Allow on a 405', () => {
    const notAllowed: ValidationIssue = {
      in: 'method',
      path: '',
      code: 'method_not_allowed',
      message: 'DELETE is not documented for this path',
    };
    const err = new ValidationError(405, [notAllowed], { headers: { Allow: 'GET, POST' } });
    expect(err.status).toBe(405);
    expect(err.headers).toEqual({ Allow: 'GET, POST' });
    expect(new ValidationError(400, [issue]).headers).toBeUndefined();
  });

  it('recognizes errors branded by another copy of the same release', () => {
    // Simulates an error created by the other (ESM or CJS) build.
    const foreign = new Error('from the other build');
    Object.defineProperty(foreign, Symbol.for(`${name}@${version}.ValidationError`), {
      value: true,
    });

    expect(isValidationError(foreign)).toBe(true);
    expect(foreign instanceof ValidationError).toBe(true);
  });

  it('rejects errors branded by a different release', () => {
    const foreign = new Error('from another version');
    Object.defineProperty(foreign, Symbol.for(`${name}@${version}-other.ValidationError`), {
      value: true,
    });

    expect(isValidationError(foreign)).toBe(false);
    expect(foreign instanceof ValidationError).toBe(false);
  });

  it('rejects values that are not validation errors', () => {
    for (const value of [new Error('plain'), {}, null, undefined, 'error', 400]) {
      expect(isValidationError(value)).toBe(false);
      expect(value instanceof ValidationError).toBe(false);
    }
  });

  it('keeps normal instanceof behavior for subclasses', () => {
    class RequestError extends ValidationError {}
    expect(new RequestError(400, []) instanceof RequestError).toBe(true);
    expect(new ValidationError(400, []) instanceof RequestError).toBe(false);
    expect(new RequestError(400, []) instanceof ValidationError).toBe(true);
  });
});
