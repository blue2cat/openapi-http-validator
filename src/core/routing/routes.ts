import { DocumentError } from '../documents/errors.ts';
import type { CompiledOperation } from '../operations.ts';
import { matchPlaceholders, matchWildcardName } from './path-templates.ts';

export interface Routes<T> {
  literals: Map<string, Routes<T>>;
  templates: Template<T>[];
  wildcard?: Routes<T>;
  endpoint?: Endpoint<T>;
}

interface Template<T> {
  literals: string[];
  weight: number;
  routes: Routes<T>;
}

interface Endpoint<T> {
  path: string;
  names: string[];
  methods: Map<string, CompiledOperation<T>>;
}

export function createRoutes<T>(): Routes<T> {
  return { literals: new Map(), templates: [] };
}

export function addRoute<T>(
  root: Routes<T>,
  entry: CompiledOperation<T>,
  options: { path: string; location: string; wildcards: boolean; caseSensitive: boolean },
): void {
  const { path, location, wildcards } = options;
  const names: string[] = [];
  let routes = root;

  const relativePath = path.slice(1);
  const segments = relativePath.split('/');

  for (const [index, segment] of segments.entries()) {
    const wildcardName = wildcards ? matchWildcardName(segment) : undefined;
    if (wildcardName !== undefined) {
      if (index !== segments.length - 1) {
        throw new DocumentError('invalid_document', location, 'Wildcard must end the path');
      }

      names.push(wildcardName);
      routes.wildcard ??= createRoutes();
      routes = routes.wildcard;
      continue;
    }

    routes = addSegment(routes, segment, names, options);
  }

  const unique = new Set(names);
  if (unique.size !== names.length) {
    throw new DocumentError('invalid_document', location, 'Duplicate path parameter');
  }

  checkDeclaredPathParameters(entry, unique, location);
  const { operation } = entry;
  routes.endpoint ??= { path: operation.path, names, methods: new Map() };

  if (routes.endpoint.path !== operation.path) {
    throw new DocumentError(
      'invalid_document',
      location,
      'Equivalent route ' + routes.endpoint.path,
    );
  }

  routes.endpoint.methods.set(operation.method, entry);
}

// A declared path parameter that the path lacks would fail every request.
function checkDeclaredPathParameters<T>(
  entry: CompiledOperation<T>,
  names: ReadonlySet<string>,
  location: string,
): void {
  for (const { definition } of entry.parameters) {
    const { name } = definition;
    if (definition.in !== 'path' || typeof name !== 'string') {
      continue;
    }

    if (!names.has(name)) {
      throw new DocumentError(
        'invalid_document',
        location,
        `Path parameter ${name} isn't in the path`,
      );
    }
  }
}

function addSegment<T>(
  routes: Routes<T>,
  segment: string,
  names: string[],
  { location, caseSensitive }: { location: string; caseSensitive: boolean },
): Routes<T> {
  const parts = parseSegment(segment, names, location);
  const literals = caseSensitive ? parts : parts.map((part) => part.toLowerCase());

  if (literals.length === 1) {
    const [normalized = ''] = literals;
    let next = routes.literals.get(normalized);

    if (!next) {
      next = createRoutes();
      routes.literals.set(normalized, next);
    }

    return next;
  }

  const existing = routes.templates.find((template) => sameLiterals(template.literals, literals));
  if (existing) {
    return existing.routes;
  }

  const next = createRoutes<T>();
  const text = literals.join('');

  routes.templates.push({ literals, weight: text.length, routes: next });
  // Stable ties follow document order.
  routes.templates.sort((a, b) => b.weight - a.weight);

  return next;
}

function parseSegment(segment: string, names: string[], location: string): string[] {
  const literals: string[] = [];
  let start = 0;
  for (const placeholder of matchPlaceholders(segment)) {
    if (start > 0 && placeholder.start === start) {
      throw new DocumentError(
        'invalid_document',
        location,
        'Adjacent path parameters need a delimiter',
      );
    }

    names.push(placeholder.name);
    literals.push(segment.slice(start, placeholder.start));
    start = placeholder.end;
  }

  literals.push(segment.slice(start));
  return literals;
}

function sameLiterals(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export interface Candidate<T> {
  endpoint: Endpoint<T>;
  captures: string[];
}

export function matchRoute<T>(
  routes: Routes<T>,
  segments: string[],
  raw: string[],
  index = 0,
): Candidate<T> | undefined {
  const { literals, templates, wildcard, endpoint } = routes;
  const segment = segments[index];
  if (segment === undefined) {
    return endpoint ? { endpoint, captures: [] } : undefined;
  }

  const literal = literals.get(segment);
  if (literal) {
    const candidate = matchRoute(literal, segments, raw, index + 1);
    if (candidate) {
      return candidate;
    }
  }

  for (const template of templates) {
    const captures = matchSegment(template.literals, segment, raw[index] ?? '');
    if (!captures) {
      continue;
    }

    const candidate = matchRoute(template.routes, segments, raw, index + 1);
    if (candidate) {
      return { endpoint: candidate.endpoint, captures: captures.concat(candidate.captures) };
    }
  }

  if (wildcard?.endpoint && segment !== '') {
    const remaining = raw.slice(index);
    return { endpoint: wildcard.endpoint, captures: [remaining.join('/')] };
  }

  return undefined;
}

function matchSegment(literals: string[], segment: string, raw: string): string[] | undefined {
  const [prefix = ''] = literals;
  const suffix = literals.at(-1) ?? '';
  if (!segment.startsWith(prefix) || !segment.endsWith(suffix)) {
    return undefined;
  }

  const captures: string[] = [];
  let start = prefix.length;
  for (let index = 1; index < literals.length - 1; index++) {
    const delimiter = literals[index] ?? '';
    const end = segment.indexOf(delimiter, start + 1);
    if (end < 0) {
      return undefined;
    }

    captures.push(raw.slice(start, end));
    start = end + delimiter.length;
  }

  const end = segment.length - suffix.length;
  if (start >= end) {
    return undefined;
  }

  captures.push(raw.slice(start, end));
  return captures;
}
