import { DocumentError } from './documents.ts';
import type { CompiledOperation } from './operations.ts';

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
  const segments = path.slice(1).split('/');
  for (const [index, segment] of segments.entries()) {
    const wildcard = wildcards ? /^(?:\*([^*{}]+)|\{([^{}]+)\}(?:\*|\(\*\)))$/.exec(segment) : null;
    if (wildcard) {
      if (index !== segments.length - 1) {
        throw new DocumentError('invalid_document', location, 'Wildcard must end the path');
      }
      names.push(wildcard[1] ?? wildcard[2] ?? '');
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

function addSegment<T>(
  routes: Routes<T>,
  segment: string,
  names: string[],
  { location, caseSensitive }: { location: string; caseSensitive: boolean },
): Routes<T> {
  const normalized = caseSensitive ? segment : segment.toLowerCase();
  const literals = normalized.split(/\{[^{}]+\}/);
  if (literals.length === 1) {
    let next = routes.literals.get(normalized);
    if (!next) {
      next = createRoutes();
      routes.literals.set(normalized, next);
    }
    return next;
  }
  for (const match of segment.matchAll(/\{([^{}]+)\}/g)) {
    names.push(match[1] ?? '');
  }
  if (literals.slice(1, -1).includes('')) {
    throw new DocumentError(
      'invalid_document',
      location,
      'Adjacent path parameters need a delimiter',
    );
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
  const segment = segments[index];
  if (segment === undefined) {
    return routes.endpoint && { endpoint: routes.endpoint, captures: [] };
  }
  const literal = routes.literals.get(segment);
  if (literal) {
    const candidate = matchRoute(literal, segments, raw, index + 1);
    if (candidate) {
      return candidate;
    }
  }
  for (const template of routes.templates) {
    const captures = matchSegment(template.literals, segment, raw[index] ?? '');
    if (!captures) {
      continue;
    }
    const candidate = matchRoute(template.routes, segments, raw, index + 1);
    if (candidate) {
      return { endpoint: candidate.endpoint, captures: captures.concat(candidate.captures) };
    }
  }
  if (routes.wildcard?.endpoint && segment !== '') {
    const remaining = raw.slice(index);
    return { endpoint: routes.wildcard.endpoint, captures: [remaining.join('/')] };
  }
  return undefined;
}

function matchSegment(literals: string[], segment: string, raw: string): string[] | undefined {
  const prefix = literals[0] ?? '';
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
