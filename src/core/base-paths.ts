import { DocumentError, isRecord, isList } from './documents.ts';
import { matchPlaceholders } from './path-templates.ts';

// The scheme is optional and can be a variable. Treat everything after // up to
// /, ? or # as authority so templated hosts and ports never become path variables.
const serverAuthority = /^(?:(?:[a-z][\w+.-]*|\{[^{}]+\}):)?\/\/[^/?#]*/i;
const queryOrFragment = /[?#].*$/;
const leadingVariable = /^\{([^{}]+)\}/;

function parseServerPath(url: string): string {
  const withoutAuthority = url.replace(serverAuthority, '');
  return withoutAuthority.replace(queryOrFragment, '');
}

export type BasePath = string | readonly (readonly string[])[];

type Server = Readonly<Record<string, unknown>>;

export function compileBasePath(
  server: Server,
  location: string,
  caseSensitive: boolean,
): BasePath {
  if (typeof server.url !== 'string') {
    throw new DocumentError('invalid_document', location, 'Expected a server URL');
  }

  const parts = compileServerParts(server, server.url, location);

  if (!caseSensitive) {
    for (const [index, values] of parts.entries()) {
      parts[index] = values.map((value) => value.toLowerCase());
    }
  }

  if (parts.every((values) => values.length === 1)) {
    const literals = parts.map((values) => values[0]);
    const literal = literals.join('');
    return literal.endsWith('/') ? literal.slice(0, -1) : literal;
  }

  return parts;
}

// Each part lists the values that can appear at that position of the base path.
function compileServerParts(server: Server, url: string, location: string): string[][] {
  // A leading variable can hold a whole origin, as in `{server}/v1`.
  const origin = leadingVariable.exec(url);
  if (origin !== null && !serverAuthority.test(url)) {
    const values = resolveVariableValues(server, origin[1] ?? '', location);
    if (values.every((value) => serverAuthority.test(value))) {
      const originPaths = values.map(parseServerPath);
      const rest = url.slice(origin[0].length);
      const restPath = rest.replace(queryOrFragment, '');
      const restParts = compileTemplate(server, restPath, location);
      return [originPaths, ...restParts];
    }
  }

  const path = parseServerPath(url);
  if (!path) {
    return [];
  }

  const absolute = path.startsWith('/') ? path : '/' + path;
  return compileTemplate(server, absolute, location);
}

function compileTemplate(server: Server, template: string, location: string): string[][] {
  const parts: string[][] = [];

  let start = 0;
  for (const placeholder of matchPlaceholders(template)) {
    if (placeholder.start > start) {
      parts.push([template.slice(start, placeholder.start)]);
    }
    const values = resolveVariableValues(server, placeholder.name, location);
    parts.push(values);
    start = placeholder.end;
  }

  if (start < template.length) {
    parts.push([template.slice(start)]);
  }

  return parts;
}

function resolveVariableValues(server: Server, name: string, location: string): string[] {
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

  return [...values];
}

// Track reachable offsets instead of expanding the Cartesian product of server variables.
export function matchBasePaths(parts: BasePath, path: string): number[] {
  if (typeof parts === 'string') {
    const literal = parts;
    const boundary = !literal || path.length === literal.length || path[literal.length] === '/';
    return boundary && path.startsWith(literal) ? [literal.length] : [];
  }

  // An empty or slash-terminated variable value can end a base in /. Matching
  // the path plus / lets such a base own the path without that slash.
  const target = path + '/';
  let offsets = new Set([0]);
  for (const values of parts) {
    const next = new Set<number>();
    for (const offset of offsets) {
      for (const value of values) {
        if (target.startsWith(value, offset)) {
          next.add(offset + value.length);
        }
      }
    }

    offsets = next;
    if (offsets.size === 0) {
      return [];
    }
  }

  const lengths = new Set<number>();

  for (const offset of offsets) {
    if (target[offset - 1] === '/') {
      lengths.add(offset - 1);
    } else if (target[offset] === '/') {
      lengths.add(offset);
    }
  }

  return [...lengths];
}
