import { describe, expect, it } from 'vitest';

import {
  appendPointer,
  encodePointerFragment,
  evaluatePointer,
  parsePointer,
} from '../../src/core/json-pointer.ts';

describe('JSON Pointer', () => {
  it('escapes ~ and / in tokens, and unescapes them in that order', () => {
    const pointer = appendPointer(appendPointer('', '/pets/{id}'), 'a~1b');
    expect(pointer).toBe('/~1pets~1{id}/a~01b');
    expect(parsePointer(pointer)).toEqual(['/pets/{id}', 'a~1b']);
    expect(parsePointer('')).toEqual([]);
  });

  it('finds values in objects and arrays', () => {
    const document = { a: [{ 'b/c': 1 }], '': 2 };
    expect(evaluatePointer(document, '/a/0/b~1c')).toBe(1);
    expect(evaluatePointer(document, '/')).toBe(2);
    expect(evaluatePointer(document, '')).toBe(document);
  });

  it('finds nothing for missing keys, bad indexes and inherited properties', () => {
    const document = { a: [1, 2] };
    expect(evaluatePointer(document, '/b')).toBeUndefined();
    expect(evaluatePointer(document, '/a/01')).toBeUndefined();
    expect(evaluatePointer(document, '/a/-')).toBeUndefined();
    expect(evaluatePointer(document, '/constructor')).toBeUndefined();
    expect(evaluatePointer(document, '/a/length')).toBeUndefined();
  });

  it('ignores inherited array entries and out-of-range indexes', () => {
    const list: unknown[] = [];
    list.length = 1;
    Object.setPrototypeOf(list, { 0: 'inherited' });
    Object.defineProperty(list, '4294967295', { value: 'outside' });
    expect(evaluatePointer(list, '/0')).toBeUndefined();
    expect(evaluatePointer(list, '/4294967295')).toBeUndefined();
  });

  it('percent-encodes a pointer for a URI fragment', () => {
    expect(encodePointerFragment('/~1a b/c%d#')).toBe('/~1a%20b/c%25d%23');
    expect(encodePointerFragment('')).toBe('');
  });

  it('encodes a lone surrogate as the replacement character instead of throwing', () => {
    expect(encodePointerFragment('/a\ud800')).toBe('/a%EF%BF%BD');
  });
});
