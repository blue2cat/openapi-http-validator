import { ValidationError } from './errors.ts';
import { normalizeHeaders } from './http/headers.ts';
import { appendPointer } from './json-pointer.ts';
import type { OperationDeclarations } from './operations.ts';
import type {
  HeaderValues,
  HttpRequest,
  SecurityHandler,
  SecurityOptions,
  ValidatorOptions,
} from './types.ts';

type Requirement = OperationDeclarations['security'][number][number];
type Authenticate = (
  request: HttpRequest,
  context: unknown,
) => Promise<ValidationError | undefined>;

export type CompileFallback = (
  scheme: Requirement['scheme'],
) => ((request: HttpRequest) => unknown) | undefined;

interface Credential {
  location: 'query' | 'cookie' | 'header';
  key: string;
  pattern?: RegExp;
}

export function compileSecurity(
  { security }: OperationDeclarations,
  options: ValidatorOptions,
  compileFallback?: CompileFallback,
): Authenticate | undefined {
  if (options.security === false || !security.length) {
    return undefined;
  }

  const handlers = typeof options.security === 'object' ? options.security.handlers : undefined;
  // An empty Security Requirement Object makes security optional.
  const optional = security.some((group) => !group.length);
  const alternatives: Check[][] = [];
  for (const group of security) {
    if (group.length) {
      alternatives.push(compileRequirements(group, handlers, compileFallback));
    }
  }

  if (!alternatives.length) {
    return undefined;
  }

  return compileAlternatives(alternatives, optional);
}

function compileRequirements(
  group: readonly Requirement[],
  handlers: SecurityOptions['handlers'],
  compileFallback: CompileFallback | undefined,
): Check[] {
  const checks: Check[] = [];
  for (const requirement of group) {
    const { name, scheme } = requirement;
    const handler = handlers && Object.hasOwn(handlers, name) ? handlers[name] : undefined;
    if (handlers && !handler) {
      throw new TypeError(`Missing security handler for ${name}`);
    }

    const fallback = compileFallback?.(scheme);
    checks.push(compileCredential(requirement, handler, fallback));
  }
  return checks;
}

function compileAlternatives(alternatives: readonly Check[][], optional: boolean): Authenticate {
  return async function authenticate(request, context) {
    const read = createReader(request);
    let missing: Check | undefined;
    let failure: ValidationError | undefined;
    let supplied = false;
    for (const group of alternatives) {
      let incomplete: Check | undefined;
      for (const check of group) {
        const value = read(check);
        supplied ||= value !== undefined;
        if (!check.isPresent(value)) {
          incomplete ??= check;
        }
      }

      if (incomplete) {
        missing ??= incomplete;
        continue;
      }

      /* oxlint-disable-next-line no-await-in-loop -- Stop after the first accepted alternative. */
      const denied = await authenticateGroup(group, request, context);
      if (!denied) {
        return undefined;
      }

      const isMoreSevere =
        !failure || denied.status >= 500 || (failure.status === 401 && denied.status === 403);
      if (isMoreSevere) {
        failure = denied;
      }
    }

    if (optional && !supplied) {
      return undefined;
    }

    return failure ?? missing?.error(401);
  };
}

type Check = ReturnType<typeof compileCredential>;

function createReader(request: HttpRequest) {
  let headers: HeaderValues | undefined;
  let query: URLSearchParams | undefined;
  const cookies = request.cookies ?? {};
  return function read(check: Check): unknown {
    const { location, key } = check;
    if (location === 'query') {
      query ??= new URLSearchParams(request.query);
      const values = query.getAll(key);
      return values.length > 1 ? values : values[0];
    }

    if (location === 'cookie') {
      return Object.hasOwn(cookies, key) ? cookies[key] : undefined;
    }

    headers ??= normalizeHeaders(request);
    const value = Object.hasOwn(headers, key) ? headers[key] : undefined;
    return value ?? check.fallback?.(request);
  };
}

async function authenticateGroup(group: readonly Check[], request: HttpRequest, context: unknown) {
  for (const check of group) {
    /* oxlint-disable-next-line no-await-in-loop -- Later handlers require the earlier schemes to succeed. */
    const denied = await check.validate(request, context);
    if (denied) {
      return denied;
    }
  }
  return undefined;
}

function resolveCredential({ scheme }: Requirement): Credential {
  const { in: location, name, type } = scheme;
  if (type === 'apiKey' && typeof name === 'string' && name) {
    if (location === 'header' || location === 'query' || location === 'cookie') {
      const key = location === 'header' ? name.toLowerCase() : name;
      return { location, key };
    }
  }

  const authorization = { location: 'header', key: 'authorization' } as const;
  if (type === 'http' && typeof scheme.scheme === 'string') {
    switch (scheme.scheme.toLowerCase()) {
      case 'basic':
        return { ...authorization, pattern: /^Basic +\S+$/i };
      case 'bearer':
        return { ...authorization, pattern: /^Bearer +\S+$/i };
    }
  }

  if (type === 'oauth2' || type === 'openIdConnect') {
    return { ...authorization, pattern: /^Bearer +\S+$/i };
  }

  throw new TypeError('Unsupported security scheme');
}

function compileCredential(
  requirement: Requirement,
  handler: SecurityHandler | undefined,
  fallback: ReturnType<CompileFallback>,
) {
  const { location, key, pattern } = resolveCredential(requirement);
  const path = appendPointer('', key);

  function error(status: number) {
    const code = status === 403 ? 'forbidden' : 'unauthorized';
    return new ValidationError(status, [
      { in: location, path, code, message: 'Authentication failed' },
    ]);
  }

  function isPresent(value: unknown) {
    return typeof value === 'string' && value.trim() !== '' && (!pattern || pattern.test(value));
  }

  async function validate(request: HttpRequest, context: unknown) {
    if (!handler) {
      return undefined;
    }

    try {
      const result: unknown = await handler({ ...requirement, request, context });
      return result === true ? undefined : error(401);
    } catch (cause) {
      if (!hasErrorStatus(cause)) {
        throw cause;
      }

      return error(cause.status);
    }
  }

  return { location, key, isPresent, validate, error, fallback };
}

function hasErrorStatus(error: unknown): error is { status: number } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof error.status === 'number' &&
    Number.isInteger(error.status) &&
    error.status >= 400 &&
    error.status <= 599
  );
}

export interface ApiKeyNames {
  readonly cookie: ReadonlySet<string>;
  readonly query: ReadonlySet<string>;
}

/** Names of declared credentials, which parameter checks must not reject as unknown. */
export function collectApiKeyNames(security: OperationDeclarations['security']): ApiKeyNames {
  const names = { cookie: new Set<string>(), query: new Set<string>() };
  for (const group of security) {
    for (const { scheme } of group) {
      const { in: location, name, type } = scheme;
      if (type === 'apiKey' && location === 'cookie' && typeof name === 'string') {
        names.cookie.add(name);
      }
      if (type === 'apiKey' && location === 'query' && typeof name === 'string') {
        names.query.add(name);
      }
    }
  }
  return names;
}
