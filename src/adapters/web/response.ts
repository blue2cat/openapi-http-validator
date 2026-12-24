import { ValidationError } from '../../core/errors.ts';
import { isJson } from '../../core/http/media.ts';
import type { PreparedResponse } from '../../core/responses.ts';
import type { HeaderValues, ResponseResult } from '../../core/types.ts';
import { isIdentityEncoding, isUtf8, readBytes, staleBodyHeaders } from '../shared/body.ts';

/** `baseHeaders` come from middleware outside the validator, so a rejection keeps them. */
export function errorResponse(error: ValidationError, baseHeaders?: Headers): Response {
  const headers = new Headers(baseHeaders);
  for (const name of [...staleBodyHeaders, 'content-encoding', 'content-type']) {
    headers.delete(name);
  }

  for (const [name, value] of Object.entries(error.headers ?? {})) {
    headers.set(name, value);
  }

  const issues = error.issues.map(({ in: location, path, code }) => ({ in: location, path, code }));
  return Response.json({ issues }, { status: error.status, headers });
}

export async function validateResponse(
  prepared: PreparedResponse,
  response: Response,
  limit: number,
): Promise<Response | ValidationError> {
  if (prepared.kind === 'invalid') {
    cancelBody(response);
    return prepared.error;
  }

  if (prepared.kind === 'valid') {
    return response;
  }

  const json = isJson(prepared.type);
  const failure = checkEncoding(response, prepared, json);
  if (failure) {
    cancelBody(response);
    return failure;
  }

  const bytes = await readResponse(response, limit);
  if (bytes instanceof ValidationError) {
    return bytes;
  }

  const body = parseBody(bytes, json);
  if (body instanceof ValidationError) {
    return body;
  }

  try {
    const result = prepared.validateBody(body);
    if (result.kind === 'invalid') {
      return result.error;
    }

    return rebuildResponse(response, result, { bytes, body, json });
  } catch (error) {
    // Deep JSON can exhaust the stack during cloning, validation or serialization.
    if (json && error instanceof RangeError) {
      return responseError('body_read_failed');
    }

    throw error;
  }
}

function rebuildResponse(
  response: Response,
  result: Extract<ResponseResult, { kind: 'valid' }>,
  { bytes, body, json }: { bytes: ArrayBuffer; body: unknown; json: boolean },
): Response {
  // The stream may have changed response.headers since the initial checks.
  const headers = toHeaders(result.headers);
  const { status, statusText } = response;
  const init = { status, statusText, headers };
  const length = headers.get('content-length');
  if (length !== null && length !== String(bytes.byteLength)) {
    headers.delete('content-length');
  }

  if (body === result.body) {
    return new Response(bytes, init);
  }

  // The core validates a copy. Equal JSON values can have different wire bytes.
  const output = json ? JSON.stringify(result.body) : String(result.body);
  const original = json ? JSON.stringify(body) : body;
  if (original === output) {
    return new Response(bytes, init);
  }

  for (const name of staleBodyHeaders) {
    headers.delete(name);
  }
  headers.delete('content-encoding');
  return new Response(output, init);
}

function toHeaders(values: HeaderValues): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(values)) {
    if (typeof value === 'string') {
      headers.set(name, value);
      continue;
    }

    for (const line of value ?? []) {
      headers.append(name, line);
    }
  }
  return headers;
}

function checkEncoding(
  response: Response,
  { type, charset }: Extract<PreparedResponse, { kind: 'body' }>,
  json: boolean,
): ValidationError | undefined {
  const encoding = response.headers.get('content-encoding');
  if (!isIdentityEncoding(encoding)) {
    return responseError('unsupported_content_encoding');
  }

  const utf8 = isUtf8(charset);
  const text = type.startsWith('text/') && type !== 'text/event-stream';
  if (!utf8 || (!json && !text)) {
    return responseError('unsupported_media_type');
  }

  return undefined;
}

function cancelBody(response: Response): void {
  const { body } = response;
  if (body && !body.locked) {
    // A tee may wait for its other branch. Cancellation is best effort.
    void body.cancel().catch(() => undefined);
  }
}

async function readResponse(
  response: Response,
  limit: number,
): Promise<ArrayBuffer | ValidationError> {
  const { body: stream } = response;
  if (!stream || response.bodyUsed || stream.locked) {
    return responseError('body_consumed');
  }

  try {
    const chunks = stream.values({ preventCancel: true });
    return await readBytes(chunks, limit);
  } catch (error) {
    cancelBody(response);
    if (error instanceof ValidationError && error.status === 413) {
      return responseError('body_too_large');
    }

    return responseError('body_read_failed');
  }
}

function parseBody(bytes: ArrayBuffer, json: boolean): unknown {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return responseError('malformed_utf8');
  }

  if (!json) {
    return text;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return responseError('malformed_json');
  }
}

function responseError(code: string): ValidationError {
  return new ValidationError(500, [
    { in: 'response', path: '', code, message: 'Cannot read response body' },
  ]);
}
