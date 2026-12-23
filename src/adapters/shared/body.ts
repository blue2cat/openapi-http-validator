import { ValidationError } from '../../core/errors.ts';
import { collectFields } from '../../core/http/fields.ts';
import { isJson } from '../../core/http/media.ts';

// Serializing a checked body can change its bytes.
export const staleBodyHeaders: readonly string[] = Object.freeze([
  'content-length',
  'etag',
  'content-md5',
  'digest',
  'content-digest',
  'repr-digest',
]);

export function resolveLimit(limit = 1048576, name = 'maxRequestBodyBytes'): number {
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new TypeError(`Invalid ${name}`);
  }

  return limit;
}

export function bodyError(status: number, code: string): ValidationError {
  return new ValidationError(status, [
    { in: 'body', path: '', code, message: 'Cannot read request body' },
  ]);
}

export function isUtf8(charset: string | undefined): boolean {
  return charset === undefined || /^utf-?8$/i.test(charset);
}

export function isIdentityEncoding(encoding: unknown): boolean {
  return (
    encoding === undefined ||
    encoding === null ||
    (typeof encoding === 'string' && encoding.toLowerCase() === 'identity')
  );
}

export function resolveParser(
  type: string,
  charset: string | undefined,
  encoding: unknown,
): (bytes: ArrayBuffer) => unknown {
  if (!isIdentityEncoding(encoding)) {
    throw new ValidationError(415, [
      {
        in: 'header',
        path: '/content-encoding',
        code: 'unsupported_content_encoding',
        message: 'Expected uncompressed input',
      },
    ]);
  }

  const utf8 = isUtf8(charset);
  const json = isJson(type);
  const form = type === 'application/x-www-form-urlencoded';
  const isParseable = json || form || type.startsWith('text/');
  if (!utf8 || !isParseable) {
    throw new ValidationError(415, [
      {
        in: 'header',
        path: '/content-type',
        code: 'unsupported_media_type',
        message: 'Unsupported request body encoding or media type',
      },
    ]);
  }

  return function parseBody(bytes) {
    if (!bytes.byteLength) {
      return undefined;
    }

    const text = decodeText(bytes);
    if (json) {
      return JSON.parse(text) as unknown;
    }

    return form ? parseForm(text) : text;
  };
}

function decodeText(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw bodyError(400, 'malformed_utf8');
  }
}

function parseForm(text: string): Record<string, string | string[]> {
  // A leading question mark belongs to the first field name in a body.
  const pairs = new URLSearchParams('&' + text);
  return collectFields(pairs);
}

export async function readBytes(
  stream: AsyncIterable<Uint8Array>,
  limit: number,
): Promise<ArrayBuffer> {
  let bytes = new Uint8Array(0);
  let size = 0;
  for await (const chunk of stream) {
    if (!(chunk instanceof Uint8Array)) {
      throw new TypeError('Expected a byte stream');
    }

    const nextSize = size + chunk.byteLength;
    if (nextSize > limit) {
      throw bodyError(413, 'body_too_large');
    }

    // Copy as we read so tiny slices cannot retain arbitrarily large buffers.
    if (nextSize > bytes.length) {
      const capacity = Math.max(nextSize, bytes.length * 2);
      const expanded = new Uint8Array(Math.min(limit, capacity));
      expanded.set(bytes);
      bytes = expanded;
    }

    bytes.set(chunk, size);
    size = nextSize;
  }
  return size === bytes.length ? bytes.buffer : bytes.buffer.slice(0, size);
}
