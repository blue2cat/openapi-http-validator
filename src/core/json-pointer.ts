/** Escapes `~` and `/` in the new token before appending it. */
export function appendPointer(pointer: string, token: string | number): string {
  const escaped = escapeToken(String(token));
  return `${pointer}/${escaped}`;
}

// Escape `~` first, or the `~1` written for a slash would become `~01`.
function escapeToken(token: string): string {
  const tildes = token.replaceAll('~', '~0');
  return tildes.replaceAll('/', '~1');
}

// RFC 6901 unescapes `~1` first, so `~01` becomes `~1`, not `/`.
function unescapeToken(token: string): string {
  const slashes = token.replaceAll('~1', '/');
  return slashes.replaceAll('~0', '~');
}

/** Returns unescaped tokens. The empty pointer refers to the whole document. */
export function parsePointer(pointer: string): string[] {
  if (pointer === '') {
    return [];
  }

  const body = pointer.slice(1);
  const tokens = body.split('/');
  return tokens.map(unescapeToken);
}

/** Returns `undefined` for missing values and inherited properties. */
export function evaluatePointer(document: unknown, pointer: string): unknown {
  let value = document;
  for (const token of parsePointer(pointer)) {
    if (Array.isArray(value)) {
      if (!/^(?:0|[1-9]\d*)$/.test(token)) {
        return undefined;
      }

      if (Number(token) >= value.length || !Object.hasOwn(value, token)) {
        return undefined;
      }

      value = value[Number(token)] as unknown;
    } else if (typeof value === 'object' && value !== null && Object.hasOwn(value, token)) {
      value = Reflect.get(value, token);
    } else {
      return undefined;
    }
  }
  return value;
}

/** Encodes a pointer for use in a URL fragment. The caller supplies the `#`. */
export function encodePointerFragment(pointer: string): string {
  // encodeURIComponent throws on a lone surrogate, which a JSON key can contain.
  const wellFormed = pointer.toWellFormed();
  const tokens = wellFormed.split('/');
  const encoded = tokens.map((token) => encodeURIComponent(token));
  return encoded.join('/');
}
