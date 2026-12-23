import { DocumentError } from './errors.ts';
import { formatLocation, type Located } from './location.ts';

/** Without `documentUrl`, this URN lets references like `#/components/schemas/Pet` resolve locally. */
export const ROOT_URN = 'urn:openapi-http-validator:root';

export function normalizeBaseUrl(documentUrl: string): string {
  const url = resolveUrl(documentUrl);
  if (url === undefined) {
    throw new DocumentError('invalid_base_url', documentUrl, `documentUrl must be an absolute URL`);
  }

  return url;
}

export function parseReference(
  ref: string,
  base: string,
  from: Located,
): { readonly url: string; readonly fragment: string } {
  if (base === ROOT_URN && !ref.startsWith('#') && parseUrl(ref) === undefined) {
    throw new DocumentError(
      'missing_base_url',
      formatLocation(from),
      `${formatLocation(from)}: the relative $ref '${ref}' needs the documentUrl option`,
    );
  }

  const target = parseUrl(ref, base);
  const fragment = target === undefined ? undefined : decodeFragment(target.hash);

  if (target === undefined || fragment === undefined || /~(?![01])/.test(fragment)) {
    throw new DocumentError(
      'invalid_reference',
      formatLocation(from),
      `${formatLocation(from)}: $ref '${ref}' isn't a valid URI reference`,
    );
  }

  target.hash = '';
  return { url: target.href, fragment };
}

export function parseUrl(ref: string, base?: string): URL | undefined {
  try {
    return new URL(ref, base);
  } catch {
    return undefined;
  }
}

export function resolveUrl(ref: string, base?: string): string | undefined {
  const url = parseUrl(ref, base);
  if (url === undefined) {
    return undefined;
  }

  url.hash = '';
  return url.href;
}

function decodeFragment(hash: string): string | undefined {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return undefined;
  }
}

export function isPointer(fragment: string): boolean {
  return fragment === '' || fragment.startsWith('/');
}
