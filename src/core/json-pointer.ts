// JSON Pointers (RFC 6901) as plain strings, such as `/paths/~1pets/get`.
// In a URI fragment they're also percent-encoded.

/** Appends one reference token to a pointer, escaping `~` and `/`. */
export function appendPointer(pointer: string, token: string | number): string {
  return `${pointer}/${String(token).replaceAll('~', '~0').replaceAll('/', '~1')}`;
}

/** Splits a pointer into its unescaped reference tokens. `''` is the whole document. */
export function parsePointer(pointer: string): string[] {
  if (pointer === '') return [];
  return pointer
    .slice(1)
    .split('/')
    .map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));
}

/**
 * Finds the value a pointer names, or `undefined`. Reads only own
 * properties, so `/constructor` doesn't find `Object.prototype.constructor`.
 */
export function evaluatePointer(document: unknown, pointer: string): unknown {
  let value = document;
  for (const token of parsePointer(pointer)) {
    if (Array.isArray(value)) {
      if (!/^(?:0|[1-9]\d*)$/.test(token)) return undefined;
      if (Number(token) >= value.length || !Object.hasOwn(value, token)) return undefined;
      value = value[Number(token)] as unknown;
    } else if (typeof value === 'object' && value !== null && Object.hasOwn(value, token)) {
      value = Reflect.get(value, token);
    } else {
      return undefined;
    }
  }
  return value;
}

/** Formats a pointer as a URI fragment, without the `#`. */
export function encodePointerFragment(pointer: string): string {
  // The tokens are already escaped, and encodeURIComponent keeps `~`.
  return pointer.split('/').map(encodeURIComponent).join('/');
}
