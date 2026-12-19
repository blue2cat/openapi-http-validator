import { DocumentError, isRecord, isList } from './documents.ts';
import { matchPlaceholders } from './path-templates.ts';

// The scheme is optional. Treat everything after // up to /, ? or # as authority
// so templated hosts and ports never become path variables.
const serverAuthority = /^(?:[a-z][\w+.-]*:)?\/\/[^/?#]*/i;
const queryOrFragment = /[?#].*$/;

function parseServerPath(url: string): string {
  const withoutAuthority = url.replace(serverAuthority, '');
  const path = withoutAuthority.replace(queryOrFragment, '');
  return path.endsWith('/') ? path.slice(0, -1) : path;
}

export type BasePath = string | readonly (readonly string[])[];

export function compileBasePath(
  server: Readonly<Record<string, unknown>>,
  location: string,
  caseSensitive: boolean,
): BasePath {
  if (typeof server.url !== 'string') {
    throw new DocumentError('invalid_document', location, 'Expected a server URL');
  }

  const path = parseServerPath(server.url);

  if (!path) {
    return '';
  }

  const absolute = path.startsWith('/') ? path : '/' + path;
  const parts: string[][] = [];

  let start = 0;
  for (const placeholder of matchPlaceholders(absolute)) {
    if (placeholder.start > start) {
      parts.push([absolute.slice(start, placeholder.start)]);
    }
    const { name } = placeholder;
    const variables = server.variables;

    let variable: unknown;
    if (isRecord(variables) && Object.hasOwn(variables, name)) {
      variable = variables[name];
    } else {
      variable = undefined;
    }

    if (!isRecord(variable) || typeof variable.default !== 'string') {
      throw new DocumentError(
        'invalid_document',
        location,
        'Missing server variable default for ' + name,
      );
    }

    const values = variable.enum ?? [variable.default];

    if (
      !isList(values) ||
      !values.every((value) => typeof value === 'string') ||
      !values.includes(variable.default)
    ) {
      throw new DocumentError(
        'invalid_document',
        location,
        'Invalid server variable enum for ' + name,
      );
    }

    parts.push([...values]);
    start = placeholder.end;
  }

  if (start < absolute.length) {
    parts.push([absolute.slice(start)]);
  }

  if (!caseSensitive) {
    for (const [index, values] of parts.entries()) {
      parts[index] = values.map((value) => value.toLowerCase());
    }
  }

  if (parts.every((values) => values.length === 1)) {
    const literals = parts.map((values) => values[0]);
    return literals.join('');
  }

  return parts;
}

// Track reachable offsets instead of expanding the Cartesian product of server variables.
export function matchBasePaths(parts: BasePath, path: string): number[] {
  if (typeof parts === 'string') {
    const literal = parts;
    const boundary = !literal || path.length === literal.length || path[literal.length] === '/';
    return boundary && path.startsWith(literal) ? [literal.length] : [];
  }

  let offsets = new Set([0]);
  for (const values of parts) {
    const next = new Set<number>();
    for (const offset of offsets) {
      for (const value of values) {
        if (path.startsWith(value, offset)) {
          next.add(offset + value.length);
        }
      }
    }

    offsets = next;
    if (offsets.size === 0) {
      return [];
    }
  }

  const matches: number[] = [];

  for (const offset of offsets) {
    if (path.length === offset || path[offset] === '/') {
      matches.push(offset);
    }
  }

  return matches;
}
