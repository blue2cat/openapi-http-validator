import type { Source } from '../documents/source.ts';
import type { RequestOptions, ResponseOptions, ValidatorOptions } from '../types.ts';
import type { SchemaPolicy } from './context.ts';

type Settings = Pick<
  RequestOptions & ResponseOptions,
  'allErrors' | 'coerceBody' | 'removeAdditional'
>;

/** Compiler settings for each kind of value that one direction validates. */
export interface SchemaPolicies {
  readonly allErrors: boolean;
  /** Serialized parameters and headers arrive as strings, so they always convert. */
  readonly parameter: SchemaPolicy;
  /** Parameters with JSON content already carry types. */
  readonly jsonParameter: SchemaPolicy;
  readonly body: SchemaPolicy;
}

export function resolveSchemaPolicies(
  source: Source,
  options: ValidatorOptions,
  direction: 'request' | 'response',
): SchemaPolicies {
  const { formats, requests, responses, validateFormats } = options;
  const isRequest = direction === 'request';
  const settings = resolveSettings(isRequest ? requests : responses);
  const { allErrors = false, coerceBody = false, removeAdditional = false } = settings;

  const shared: SchemaPolicy = {
    // A default stands in for a value the client omitted. Filling one into a
    // response would hide that the handler left the value out.
    useDefaults: isRequest,
    allErrors,
    access: { forbidden: isRequest ? 'readOnly' : 'writeOnly', schemas: source.schemas },
    formats,
    validateFormats: validateFormats !== false,
    mode: validateFormats === 'full' ? 'full' : 'fast',
  };

  return {
    allErrors,
    parameter: { ...shared, coerceTypes: true },
    jsonParameter: { ...shared, coerceTypes: false },
    body: { ...shared, coerceTypes: coerceBody, removeAdditional },
  };
}

function resolveSettings(settings: boolean | Settings | undefined): Settings {
  return typeof settings === 'object' ? settings : {};
}
