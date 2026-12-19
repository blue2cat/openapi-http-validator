import { ValidationError } from './core/errors.ts';

// Serializing a checked body can change its bytes.
export const staleBodyHeaders: readonly string[] = Object.freeze([
  'content-length',
  'etag',
  'content-md5',
  'digest',
  'content-digest',
  'repr-digest',
]);

export function resolveLimit(limit = 1048576): number {
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new TypeError('Invalid maxBodyBytes');
  }
  return limit;
}

export function bodyError(status: number, code: string): ValidationError {
  return new ValidationError(status, [
    { in: 'body', path: '', code, message: 'Cannot read request body' },
  ]);
}

export async function readText(stream: AsyncIterable<Uint8Array>, limit: number): Promise<string> {
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for await (const chunk of stream) {
    size += chunk.byteLength;
    if (size > limit) {
      throw bodyError(413, 'body_too_large');
    }
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

export function parseJson(text: string): unknown {
  if (text === '') {
    return undefined;
  }
  return JSON.parse(text) as unknown;
}
