import { formatLocation } from '../documents/location.ts';
import { appendPointer } from '../json-pointer.ts';
import type { CompiledOperation, Operations } from '../operations.ts';
import type { ValidatorOptions, SkipReason } from '../types.ts';
import { compileBasePath, matchBasePaths, type BasePath } from './base-paths.ts';
import type { RoutingFailure } from './errors.ts';
import { addRoute, createRoutes, matchRoute, type Routes, type Candidate } from './routes.ts';

type Match<T> =
  | {
      kind: 'matched';
      compiled: CompiledOperation<T>;
      basePath: string;
      rawParams: Readonly<Record<string, string>>;
    }
  | { kind: 'skipped'; reason: SkipReason }
  | RoutingFailure;

interface Mount<T> {
  base: BasePath;
  routes: Routes<T>;
}

export function compileRouter<T>(
  operations: Operations<T>,
  options: ValidatorOptions = {},
): (method: string, path: string) => Match<T> {
  const {
    caseSensitivePaths = true,
    strictTrailingSlash = false,
    ignoreUndocumented = false,
  } = options;

  const ignored = compileIgnore(options.ignorePaths);
  const mounts = compileMounts(operations, options);

  return function matchOperation(method, path) {
    // Reject before skipping: a framework may still route such a path to a documented handler.
    if (!isEncodedPath(path)) {
      return { kind: 'malformed_path', message: 'Expected a percent-encoded absolute path' };
    }

    if (ignored?.(path)) {
      return { kind: 'skipped', reason: 'ignored' };
    }

    const normalized = caseSensitivePaths ? path : path.toLowerCase();
    const bases = matchMounts(mounts, normalized);
    if (!bases.length) {
      return { kind: 'skipped', reason: 'unmanaged' };
    }

    try {
      decodeURIComponent(path);
    } catch {
      return { kind: 'malformed_path', message: 'Malformed path encoding' };
    }

    for (const { routes, length } of bases) {
      const relative = path.slice(length);
      if (strictTrailingSlash && !relative) {
        continue;
      }

      const suffix = normalizeSlash(relative, strictTrailingSlash);
      const joinedSegments = suffix.slice(1);
      const raw = joinedSegments.split('/');
      const segments = caseSensitivePaths ? raw : raw.map((segment) => segment.toLowerCase());

      const candidate = matchRoute(routes, segments, raw);
      if (candidate) {
        return selectMethod(
          candidate,
          method.toUpperCase(),
          path.slice(0, length),
          ignoreUndocumented,
        );
      }
    }

    if (ignoreUndocumented) {
      return { kind: 'skipped', reason: 'undocumented' };
    }

    return { kind: 'not_found' };
  };
}

// Framework URL parsers treat #, ? and \ as delimiters and strip whitespace, so they
// would route a different path than this one. ASCII also keeps toLowerCase from
// changing offsets.
const printablePath = /^\/[\x21-\x7E]*$/;
const urlDelimiter = /[#?\\]/;

function isEncodedPath(path: string): boolean {
  return printablePath.test(path) && !urlDelimiter.test(path);
}

function compileIgnore(ignore: ValidatorOptions['ignorePaths']) {
  if (!(ignore instanceof RegExp)) {
    return ignore;
  }

  // Global and sticky patterns advance lastIndex. Reset our own copy for each request.
  const pattern = new RegExp(ignore.source, ignore.flags);

  return (path: string) => {
    pattern.lastIndex = 0;
    return pattern.test(path);
  };
}

function compileMounts<T>(operations: Operations<T>, options: ValidatorOptions): Mount<T>[] {
  const mounts = new Map<string, Mount<T>>();
  const servers = new Map<object, Mount<T>>();
  const { caseSensitivePaths = true, strictTrailingSlash = false, wildcardPaths = false } = options;

  function resolveMount(server: Readonly<Record<string, unknown>>, location: string): Mount<T> {
    const existing = servers.get(server);
    if (existing) {
      return existing;
    }

    const base = compileBasePath(server, location, caseSensitivePaths);
    const key = JSON.stringify(base);

    let mount = mounts.get(key);
    if (!mount) {
      mount = { base, routes: createRoutes() };
      mounts.set(key, mount);
    }

    servers.set(server, mount);

    return mount;
  }

  for (const entry of operations.entries) {
    const pointer = appendPointer('/paths', entry.operation.path);
    const location = formatLocation({ url: operations.rootUrl, pointer });
    const path = normalizeSlash(entry.operation.path, strictTrailingSlash);

    for (const server of entry.servers) {
      const mount = resolveMount(server, location);
      addRoute(mount.routes, entry, {
        path,
        location,
        wildcards: wildcardPaths,
        caseSensitive: caseSensitivePaths,
      });
    }
  }

  return [...mounts.values()];
}

function normalizeSlash(path: string, strict: boolean): string {
  if (!strict && path.length > 1 && path.endsWith('/')) {
    return path.slice(0, -1);
  }

  return path;
}

function matchMounts<T>(mounts: Mount<T>[], path: string) {
  const matches: { routes: Routes<T>; length: number }[] = [];
  for (const { base, routes } of mounts) {
    const lengths = matchBasePaths(base, path);
    for (const length of lengths) {
      matches.push({ routes, length });
    }
  }

  // Try the longest base path first.
  matches.sort((a, b) => b.length - a.length);
  return matches;
}

// Select the path first. HEAD and OPTIONS require their own declarations.
function selectMethod<T>(
  { endpoint, captures }: Candidate<T>,
  method: string,
  basePath: string,
  ignoreUndocumented: boolean,
): Match<T> {
  const compiled = endpoint.methods.get(method);
  if (!compiled) {
    if (ignoreUndocumented) {
      return { kind: 'skipped', reason: 'undocumented' };
    }

    return { kind: 'method_not_allowed', allow: [...endpoint.methods.keys()] };
  }

  const pairs = endpoint.names.map((name, index) => [name, captures[index] ?? ''] as const);

  return { kind: 'matched', compiled, basePath, rawParams: Object.fromEntries(pairs) };
}
