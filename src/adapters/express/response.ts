import { ValidationError } from '../../core/errors.ts';
import { isJson } from '../../core/http/media.ts';
import type { HttpResponse, ResponseResult } from '../../core/types.ts';
/* oxlint-disable no-param-reassign -- Express middleware installs hooks on the outgoing response. */
import { staleBodyHeaders } from '../shared/body.ts';

interface Check {
  head: boolean;
  validate: (response: HttpResponse) => ResponseResult;
  report: ((error: ValidationError, body: unknown) => void) | undefined;
  next: (error: unknown) => void;
}

const pending: unique symbol = Symbol('response checks');

export interface ExpressResponse {
  locals: Record<string, unknown>;
  statusCode: number;
  status(code: number): ExpressResponse;
  headersSent: boolean;
  getHeaders(): Record<string, string | string[] | number | undefined>;
  setHeader(name: string, value: string): void;
  removeHeader(name: string): void;
  json(...args: unknown[]): ExpressResponse;
  send(...args: unknown[]): ExpressResponse;
  end(...args: unknown[]): ExpressResponse;
}

interface PendingResponse extends ExpressResponse {
  [pending]?: Check[];
}

export function cancelResponse(response: PendingResponse): void {
  delete response[pending];
}

type Method = 'json' | 'send' | 'end';

export function interceptResponse(response: PendingResponse, check: Check): void {
  if (response[pending]) {
    response[pending].push(check);
    return;
  }

  response[pending] = [check];
  const json = response.json.bind(response);
  const send = response.send.bind(response);
  const end = response.end.bind(response);

  // Express delegates json to send and send to end. Consume the checks before
  // dispatch so these calls and any error handler can use the same methods.
  function dispatch(method: Method, args: unknown[]): ExpressResponse {
    // Let Express resolve legacy status arguments before its nested json, send or end call.
    if (isLegacyStatusCall(method, args)) {
      return method === 'json' ? json(...args) : send(...args);
    }

    const checks = response[pending];
    cancelResponse(response);
    if (!checks || response.headersSent) {
      return forward(method, args);
    }

    let output;
    try {
      output = validateOutput(response, checks, { method, value: args[0], encoding: args[1] });
    } catch (error) {
      clearErrorResponseHeaders(response);
      checks.at(-1)?.next(error);
      return response;
    }

    if (!output) {
      return forward(method, args);
    }

    clearBodyHeaders(response);
    if (output.type !== undefined) {
      response.setHeader('content-type', output.type);
    }

    if (output.json) {
      return json(output.value);
    }

    args[0] = output.value;
    // The checked body is already decoded, so the caller's encoding no longer applies.
    if (method === 'end' && typeof args[1] === 'string') {
      args[1] = 'utf8';
    }
    return forward(method, args);
  }

  function forward(method: Method, args: unknown[]): ExpressResponse {
    if (method === 'end') {
      return end(...args);
    }

    return method === 'json' ? json(args[0]) : send(args[0]);
  }

  response.json = (...args) => dispatch('json', args);
  response.send = (...args) => dispatch('send', args);
  response.end = (...args) => dispatch('end', args);
}

function isLegacyStatusCall(method: Method, args: unknown[]): boolean {
  if (method === 'json') {
    return args.length === 2;
  }

  if (method === 'send') {
    return args.length === 2 || typeof args[0] === 'number';
  }

  return false;
}

function clearBodyHeaders(response: ExpressResponse): void {
  for (const name of staleBodyHeaders) {
    response.removeHeader(name);
  }
}

function clearErrorResponseHeaders(response: ExpressResponse): void {
  clearBodyHeaders(response);
  response.removeHeader('content-type');
  response.removeHeader('content-encoding');
  response.removeHeader('set-cookie');
}

interface Input {
  method: Method;
  encoding: unknown;
  value: unknown;
}

interface Output {
  json: boolean;
  type: string | undefined;
  value: unknown;
}

function validateOutput(
  response: ExpressResponse,
  checks: Check[],
  input: Input,
): Output | undefined {
  const { statusCode: status } = response;
  const headers = collectHeaders(response);
  const { method, value } = input;
  const json = method === 'json' || (method === 'send' && isJsonValue(value));
  // Express computes HEAD representation headers from the original value, then drops it.
  let body = checks[0]?.head ? undefined : resolveBody(input);
  if (!json && body !== undefined) {
    headers['content-type'] ??= resolveType(method, value);
  }

  const media = normalizeType(headers['content-type']);
  if (!json && body instanceof Uint8Array && media.startsWith('text/')) {
    body = new TextDecoder().decode(body);
  }

  // A string or bytes sent with a JSON media type is checked as parsed JSON.
  const rawJson = !json && body !== undefined && isJson(media);
  if (rawJson) {
    const parsed = parseJson(body, checks);
    if (!parsed.ok) {
      return undefined;
    }

    body = parsed.body;
  }

  let checked = false;
  for (const check of checks) {
    const result = check.validate({ status, headers, body });
    if (result.kind === 'invalid') {
      reportFailure(check, result.error, value);
      continue;
    }

    checked = true;
    headers['content-type'] = result.headers['content-type'];
    body = result.body;
  }

  if (!checked || body === undefined) {
    return undefined;
  }

  const type = headers['content-type'];
  const output = json ? body : serializeBody(body, rawJson);
  return { json, type: typeof type === 'string' ? type : undefined, value: output };
}

function collectHeaders(response: ExpressResponse) {
  const headers: Record<string, string | readonly string[] | undefined> = {};
  for (const [name, value] of Object.entries(response.getHeaders())) {
    headers[name] = typeof value === 'number' ? String(value) : value;
  }
  return headers;
}

function isJsonValue(value: unknown): boolean {
  return (
    value !== null && value !== undefined && typeof value !== 'string' && !ArrayBuffer.isView(value)
  );
}

function resolveBody({ method, value, encoding }: Input): unknown {
  if (method === 'end' && typeof value === 'string' && typeof encoding === 'string') {
    if (!Buffer.isEncoding(encoding)) {
      throw new TypeError('Invalid response encoding');
    }

    return Buffer.from(value, encoding);
  }

  if (method === 'end' && (typeof value === 'function' || value === null)) {
    return undefined;
  }

  if (method === 'send' && value === null) {
    return '';
  }

  return value;
}

function resolveType(method: Method, body: unknown): string {
  if (typeof body !== 'string') {
    return 'application/octet-stream';
  }

  return method === 'send' ? 'text/html' : 'text/plain';
}

function parseJson(value: unknown, checks: Check[]): { ok: true; body: unknown } | { ok: false } {
  const text = value instanceof Uint8Array ? new TextDecoder().decode(value) : String(value);
  try {
    return { ok: true, body: JSON.parse(text) as unknown };
  } catch {
    const error = new ValidationError(500, [
      { in: 'response', path: '', code: 'malformed_json', message: 'Invalid JSON response' },
    ]);
    for (const check of checks) {
      reportFailure(check, error, value);
    }
    return { ok: false };
  }
}

function serializeBody(body: unknown, rawJson: boolean): unknown {
  if (rawJson || Array.isArray(body)) {
    return JSON.stringify(body);
  }

  if (body instanceof Uint8Array) {
    return Buffer.from(body);
  }

  if (typeof body === 'number' || typeof body === 'boolean' || body === null) {
    return String(body);
  }

  return body;
}

function reportFailure(check: Check, error: ValidationError, value: unknown): void {
  if (!check.report) {
    throw error;
  }

  check.report(error, value);
}

function normalizeType(header: string | readonly string[] | undefined): string {
  const line = typeof header === 'string' ? header : header?.[0];
  if (line === undefined) {
    return '';
  }

  const [name = ''] = line.split(';', 1);
  const trimmed = name.trim();
  return trimmed.toLowerCase();
}
