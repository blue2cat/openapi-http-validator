import { describe, expect, it } from 'vitest';

import { deepFreeze, toWire } from './helpers.ts';
import { translateEovError } from './runners/eov-errors.ts';

describe('translateEovError', () => {
  // Shapes from EOV's `ajvErrorsToValidatorError` and `HttpError`.
  it('takes `in` from the first path segment and `code` from `errorCode`', () => {
    const error = {
      status: 400,
      errors: [
        { path: '/params/id', message: '-', errorCode: 'type.openapi.validation' },
        { path: '/headers/x-id', message: '-', errorCode: 'required.openapi.validation' },
        { path: '/body/items/0/a~1b', message: '-', errorCode: 'format.openapi.validation' },
        { path: '/response', message: '-', errorCode: 'type.openapi.validation' },
      ],
    };
    expect(translateEovError(error)).toEqual([
      { in: 'path', path: '/id', code: 'type' },
      { in: 'header', path: '/x-id', code: 'required' },
      { in: 'body', path: '/items/0/a~1b', code: 'format' },
      { in: 'response', path: '', code: 'type' },
    ]);
  });

  it('classifies 404 and 405 by status', () => {
    expect(translateEovError({ status: 404, errors: [{ path: '/v1/x', message: '-' }] })).toEqual([
      { in: 'path', path: '', code: 'not_found' },
    ]);
    expect(translateEovError({ status: 405, errors: [{ path: '/v1/x', message: '-' }] })).toEqual([
      { in: 'method', path: '', code: 'method_not_allowed' },
    ]);
  });

  it('throws on errors it cannot classify', () => {
    expect(() => translateEovError({ status: 415, errors: [{ path: '/v1/x' }] })).toThrow(
      /No translation/,
    );
    expect(() => translateEovError(new Error('boom'))).toThrow(/No translation/);
  });
});

describe('deepFreeze', () => {
  it('freezes nested objects and arrays, and survives cycles', () => {
    const value = { a: { b: [{ c: 1 }] }, self: {} };
    value.self = value;
    deepFreeze(value);
    expect(Object.isFrozen(value.a.b[0])).toBe(true);
    expect(Object.isFrozen(value.a.b)).toBe(true);
  });
});

describe('toWire', () => {
  it('sends `json` as JSON and lower-cases header names', () => {
    expect(toWire({ method: 'POST', url: '/x', headers: { 'X-Id': '1' }, json: { a: 1 } })).toEqual(
      {
        method: 'POST',
        url: '/x',
        headers: { 'content-type': 'application/json', 'x-id': '1' },
        body: '{"a":1}',
      },
    );
  });

  it('keeps a content-type the case sets', () => {
    const wire = toWire({
      method: 'POST',
      url: '/x',
      headers: { 'Content-Type': 'application/vnd+json' },
      json: 1,
    });
    expect(wire.headers).toEqual({ 'content-type': 'application/vnd+json' });
  });
});
