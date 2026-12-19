import { ValidationError } from './errors.ts';
import { appendPointer } from './json-pointer.ts';
import type { OperationDeclarations } from './operations.ts';
import type { HttpRequest, SecurityHandler, ValidatorOptions } from './types.ts';
import { normalizeHeaders } from './validation.ts';

type Requirement = OperationDeclarations['security'][number][number];
type Authenticate = (
  request: HttpRequest,
  context: unknown,
) => Promise<ValidationError | undefined>;

export function compileSecurity(
  { security }: OperationDeclarations,
  options: ValidatorOptions,
): Authenticate | undefined {
  if (options.security === false || !security.length) {
    return undefined;
  }
  const handlers = typeof options.security === 'object' ? options.security.handlers : undefined;
  const optional = security.some((group) => !group.length);
  const alternatives: ReturnType<typeof compileCredential>[][] = [];
  const names = new Set<string>();
  for (const group of security) {
    if (!group.length) {
      continue;
    }
    const checks = [];
    for (const requirement of group) {
      const { name } = requirement;
      const handler = handlers && Object.hasOwn(handlers, name) ? handlers[name] : undefined;
      if (handlers && !handler) {
        throw new TypeError(`Missing security handler for ${name}`);
      }
      const check = compileCredential(requirement, handler);
      names.add(check.header);
      checks.push(check);
    }
    alternatives.push(checks);
  }
  const headerNames = Array.from(names);
  return async function authenticate(request, context) {
    const headers = normalizeHeaders(request);
    if (optional && !headerNames.some((name) => headers[name] !== undefined)) {
      return undefined;
    }
    let failure: ValidationError | undefined;
    for (const group of alternatives) {
      for (const check of group) {
        /* oxlint-disable-next-line no-await-in-loop -- Stop at the first failed requirement or successful alternative. */
        failure = await check.validate(headers[check.header], request, context);
        if (failure) {
          break;
        }
      }
      if (!failure) {
        return undefined;
      }
    }
    return failure;
  };
}

function compileCredential(requirement: Requirement, handler: SecurityHandler | undefined) {
  const { scheme } = requirement;
  const bearer = scheme.type === 'http' && scheme.scheme === 'bearer';
  let header = 'authorization';
  if (!bearer) {
    if (scheme.type !== 'apiKey' || scheme.in !== 'header' || typeof scheme.name !== 'string') {
      throw new TypeError('Only bearer and header API keys are supported');
    }
    header = scheme.name.toLowerCase();
  }
  const path = appendPointer('', header);
  async function validate(value: unknown, request: HttpRequest, context: unknown) {
    const present =
      typeof value === 'string' && value.trim() !== '' && (!bearer || /^Bearer +\S+$/i.test(value));
    let status = 401;
    if (present) {
      if (!handler) {
        return undefined;
      }
      try {
        const result: unknown = await handler({ ...requirement, request, context });
        if (result === true) {
          return undefined;
        }
      } catch (error) {
        if (!hasErrorStatus(error)) {
          throw error;
        }
        status = error.status;
      }
    }
    const code = status === 403 ? 'forbidden' : 'unauthorized';
    return new ValidationError(status, [
      { in: 'header', path, code, message: 'Authentication failed' },
    ]);
  }
  return { header, validate };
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
