import type {
  FormatCheck,
  RequestOptions,
  ResponseOptions,
  SecurityOptions,
  ValidatorOptions,
} from './types.ts';

type OptionCheck = (value: unknown) => boolean;

function isBoolean(value: unknown): boolean {
  return typeof value === 'boolean';
}

const requestChecks = {
  allowUnknownQueryParameters: isBoolean,
  allErrors: isBoolean,
  coerceBody: (value) => isBoolean(value) || value === 'array',
  removeAdditional: (value) => isBoolean(value) || value === 'all' || value === 'failing',
} satisfies Record<keyof RequestOptions, OptionCheck>;

const validatorChecks = {
  baseUrl: (value) => typeof value === 'string',
  readDocument: (value) => typeof value === 'function',
  validateSpec: isBoolean,
  ignorePaths: (value) => value instanceof RegExp || typeof value === 'function',
  ignoreUndocumented: isBoolean,
  caseSensitivePaths: isBoolean,
  strictTrailingSlash: isBoolean,
  wildcardPaths: isBoolean,
  requests: (value) => isBoolean(value) || isOptionsObject(value),
  responses: (value) => isBoolean(value) || isOptionsObject(value),
  security: (value) => isBoolean(value) || isOptionsObject(value),
  formats: isOptionsObject,
  validateFormats: (value) => isBoolean(value) || value === 'fast' || value === 'full',
} satisfies Record<keyof ValidatorOptions, OptionCheck>;

function isOptionsObject(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function validateOptions(options: ValidatorOptions): ValidatorOptions {
  if (!isOptionsObject(options)) {
    throw new TypeError('Expected an options object');
  }

  const settings = { ...options };
  validateFields(settings, validatorChecks, '');
  if (settings.formats) {
    settings.formats = validateFormats(settings.formats);
  }

  if (typeof settings.responses === 'object') {
    settings.responses = validateResponseOptions(settings.responses);
  }

  if (typeof settings.security === 'object') {
    settings.security = validateSecurityOptions(settings.security);
  }

  if (typeof settings.requests === 'object') {
    settings.requests = validateRequestOptions(settings.requests);
  }

  return settings;
}

function validateRequestOptions(requests: RequestOptions): RequestOptions {
  const copy = { ...requests };
  validateFields(copy, requestChecks, 'requests.');
  return copy;
}

function validateResponseOptions(responses: ResponseOptions): ResponseOptions {
  const { allErrors, coerceBody, removeAdditional } = requestChecks;
  const copy = { ...responses };
  validateFields(copy, { allErrors, coerceBody, removeAdditional }, 'responses.');
  return copy;
}

function validateSecurityOptions(security: SecurityOptions): SecurityOptions {
  validateFields(security, { handlers: isOptionsObject }, 'security.');
  const { handlers } = security;
  if (!handlers) {
    return {};
  }

  for (const handler of Object.values(handlers)) {
    if (typeof handler !== 'function') {
      throw new TypeError('Invalid security handler');
    }
  }
  return { handlers: { ...handlers } };
}

function validateFormats(
  formats: Readonly<Record<string, FormatCheck>>,
): Record<string, FormatCheck> {
  const checks = { ...formats };
  for (const [name, check] of Object.entries(checks)) {
    if (check instanceof RegExp) {
      continue;
    }

    if (typeof check === 'function') {
      validateCallback(name, check);
      continue;
    }

    if (!isOptionsObject(check) || (check.type !== 'number' && check.type !== 'string')) {
      throw new TypeError(`Invalid format ${name}`);
    }

    validateCallback(name, check.validate);
    checks[name] = { ...check };
  }
  return checks;
}

function validateCallback(name: string, callback: unknown): void {
  if (
    typeof callback !== 'function' ||
    Object.prototype.toString.call(callback) !== '[object Function]'
  ) {
    throw new TypeError(`Expected a synchronous format check for ${name}`);
  }
}

function validateFields(
  options: object,
  checks: Readonly<Record<string, OptionCheck>>,
  prefix: string,
): void {
  for (const [name, value] of Object.entries(options)) {
    const check = Object.hasOwn(checks, name) ? checks[name] : undefined;
    if (!check || (value !== undefined && !check(value))) {
      throw new TypeError(`Invalid or unsupported option ${prefix}${name}`);
    }
  }
}
