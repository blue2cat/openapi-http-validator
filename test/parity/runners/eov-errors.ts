import type { IssueLocation } from '../../../src/index.ts';
import type { ExpectedIssue } from '../../cases/types.ts';
import { prop } from '../helpers.ts';

// EOV's error paths point into the object it validates.
const locations = new Map<string, IssueLocation>([
  ['params', 'path'],
  ['query', 'query'],
  ['headers', 'header'],
  ['cookies', 'cookie'],
  ['body', 'body'],
  ['response', 'response'],
]);

/**
 * Throws on anything it can't classify, so a port can't silently lose an
 * error. Any matching on message text belongs here: EOV is pinned.
 */
export function translateEovError(error: unknown, scheme?: object): ExpectedIssue[] {
  const status = prop(error, 'status');
  const errors = prop(error, 'errors');
  // A spec that fails to load fails every request, with no issues.
  if (matches(error, /^openapi\.validator: args\.apiDoc was invalid/)) return [];
  if (!Array.isArray(errors)) throw untranslatable(status, error);
  return errors.map((item: unknown) => translateItem(status, item, scheme));
}

function translateItem(status: unknown, item: unknown, scheme?: object): ExpectedIssue {
  const path = prop(item, 'path');
  const errorCode = prop(item, 'errorCode');
  if (typeof errorCode === 'string' && typeof path === 'string') {
    const [, first = '', ...rest] = path.split('/');
    const location = locations.get(first);
    if (location) {
      return {
        in: location,
        path: rest.length > 0 ? `/${rest.join('/')}` : '',
        code: errorCode.replace(/\.openapi\.validation$/, ''),
      };
    }
    // EOV validates a selected discriminator branch against the body directly.
    if (status === 400 && errorCode === 'required.openapi.validation' && path.startsWith('/'))
      return { in: 'body', path, code: 'required' };
  }
  if (status === 400 && matches(item, /^multipart file/))
    return { in: 'body', path: '', code: 'required' };
  if (status === 401 || status === 403) {
    const code = status === 401 ? 'unauthorized' : 'forbidden';
    const location = prop(scheme, 'in');
    const name = prop(scheme, 'name');
    if (
      (location === 'query' || location === 'cookie' || location === 'header') &&
      typeof name === 'string' &&
      !matches(item, /^Authorization header/)
    ) {
      const key = location === 'header' ? name.toLowerCase() : name;
      return { in: location, path: '/' + key.replaceAll('~', '~0').replaceAll('/', '~1'), code };
    }
    if (matches(item, /^cookie 'JSESSIONID' required/))
      return { in: 'cookie', path: '/JSESSIONID', code };
    if (matches(item, /^('X-API-Key' header required|invalid credentials)/))
      return { in: 'header', path: '/x-api-key', code };
    return { in: 'header', path: '', code };
  }
  if (status === 500 && matches(item, /^a security handler for/))
    return { in: 'header', path: '', code: 'missing_security_handler' };
  if (status === 500 && path === '/response' && matches(item, /^response body required/))
    return { in: 'response', path: '', code: 'required' };
  if (status === 500 && path === '/response' && matches(item, /^response should NOT/))
    return { in: 'response', path: '', code: 'unexpected_body' };
  const message = prop(item, 'message');
  if (status === 400 && typeof message === 'string') {
    const tag = /^'([^']+)' must be equal to one of the allowed values: /.exec(message)?.[1];
    if (tag)
      return {
        in: 'body',
        path: '/' + tag.replaceAll('~', '~0').replaceAll('/', '~1'),
        code: 'discriminator',
      };
  }
  if (status === 400 && matches(item, /^malformed uri/)) {
    return { in: 'path', path: '', code: 'malformed_uri' };
  }
  if (status === 415 && matches(item, /^unsupported media type /)) {
    return { in: 'header', path: '/content-type', code: 'unsupported_media_type' };
  }
  if (status === 400 && typeof path === 'string' && path.startsWith('/query/')) {
    const name = path.slice('/query/'.length).replaceAll('~', '~0').replaceAll('/', '~1');
    const issue = { in: 'query', path: '/' + name } as const;
    if (matches(item, /^Unknown query parameter /)) return { ...issue, code: 'unknown_parameter' };
    if (matches(item, /^Empty value found for query parameter /))
      return { ...issue, code: 'empty_value' };
    if (matches(item, /^Parameter .* must be url encoded/))
      return { ...issue, code: 'reserved_character' };
  }
  if (status === 404) return { in: 'path', path: '', code: 'not_found' };
  if (status === 405) return { in: 'method', path: '', code: 'method_not_allowed' };
  throw untranslatable(status, item);
}

function matches(value: unknown, pattern: RegExp): boolean {
  const message = prop(value, 'message');
  return typeof message === 'string' && pattern.test(message);
}

function untranslatable(status: unknown, value: unknown): Error {
  return new Error(
    `No translation for this EOV error (${String(status)}): ${JSON.stringify(value)}`,
  );
}
