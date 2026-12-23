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
  collectAllIssues: isBoolean,
  coerceBody: (value) => isBoolean(value) || value === 'array',
  removeAdditionalProperties: (value) => isBoolean(value) || value === 'all' || value === 'failing',
} satisfies Record<keyof RequestOptions, OptionCheck>;

const validatorChecks = {
  documentUrl: (value) => typeof value === 'string',
  readDocument: (value) => typeof value === 'function',
  validateSpec: isBoolean,
  ignorePaths: (value) => value instanceof RegExp || typeof value === 'function',
  ignoreUndocumented: isBoolean,
  caseSensitivePaths: isBoolean,
  strictTrailingSlash: isBoolean,
  wildcardPaths: isBoolean,
  validateRequests: (value) => isBoolean(value) || isOptionsObject(value),
  validateResponses: (value) => isBoolean(value) || isOptionsObject(value),
  validateSecurity: (value) => isBoolean(value) || isOptionsObject(value),
  customFormats: isOptionsObject,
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
  const { customFormats, validateRequests, validateResponses, validateSecurity } = settings;
  if (customFormats) {
    settings.customFormats = validateFormats(customFormats);
  }

  if (typeof validateResponses === 'object') {
    settings.validateResponses = validateResponseOptions(validateResponses);
  }

  if (typeof validateSecurity === 'object') {
    settings.validateSecurity = validateSecurityOptions(validateSecurity);
  }

  if (typeof validateRequests === 'object') {
    settings.validateRequests = validateRequestOptions(validateRequests);
  }

  return settings;
}

function validateRequestOptions(validateRequests: RequestOptions): RequestOptions {
  const copy = { ...validateRequests };
  validateFields(copy, requestChecks, 'validateRequests.');
  return copy;
}

function validateResponseOptions(validateResponses: ResponseOptions): ResponseOptions {
  const { collectAllIssues, coerceBody, removeAdditionalProperties } = requestChecks;
  const copy = { ...validateResponses };
  validateFields(
    copy,
    { collectAllIssues, coerceBody, removeAdditionalProperties },
    'validateResponses.',
  );
  return copy;
}

function validateSecurityOptions(validateSecurity: SecurityOptions): SecurityOptions {
  validateFields(validateSecurity, { handlers: isOptionsObject }, 'validateSecurity.');
  const { handlers } = validateSecurity;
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
  customFormats: Readonly<Record<string, FormatCheck>>,
): Record<string, FormatCheck> {
  const checks = { ...customFormats };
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
