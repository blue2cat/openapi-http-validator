import { DocumentError, isRecord, isList } from './documents.ts';

export type BasePath = string | readonly (readonly string[])[];

export function compileBasePath(
  server: Readonly<Record<string, unknown>>,
  location: string,
  caseSensitive: boolean,
): BasePath {
  if (typeof server.url !== 'string') {
    throw new DocumentError('invalid_document', location, 'Expected a server URL');
  }
  // Strip the authority before interpreting variables, including templated hosts and ports.
  const pathname = server.url.replace(/^(?:[a-z][\w+.-]*:)?\/\/[^/?#]*/i, '');
  const withoutQuery = pathname.replace(/[?#].*$/, '');
  const path = withoutQuery.replace(/\/$/, '');
  if (!path) {
    return '';
  }
  const absolute = path.startsWith('/') ? path : '/' + path;
  const parts: string[][] = [];
  let start = 0;
  for (const match of absolute.matchAll(/\{([^{}]+)\}/g)) {
    if (match.index > start) {
      parts.push([absolute.slice(start, match.index)]);
    }
    const name = match[1] ?? '';
    const variables = server.variables;
    const variable =
      isRecord(variables) && Object.hasOwn(variables, name) ? variables[name] : undefined;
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
    start = match.index + match[0].length;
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
