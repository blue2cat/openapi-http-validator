type Definition = Readonly<Record<string, unknown>>;

/** A Parameter or Header Object's fields with OpenAPI's defaults applied. */
export interface ParameterFields {
  /** Lower-case for headers. */
  readonly name: string;
  readonly location: string;
  readonly required: boolean;
  /** Compilation rejects a style that the location doesn't support. */
  readonly style: unknown;
  readonly explode: boolean;
  readonly allowEmptyValue: boolean;
  readonly allowReserved: boolean;
}

export function normalizeParameter(
  definition: Definition,
  { name, location }: Pick<ParameterFields, 'name' | 'location'>,
): ParameterFields {
  const { required, explode, allowEmptyValue, allowReserved } = definition;
  const style = definition.style ?? resolveDefaultStyle(location);
  // OpenAPI's default is false for deepObject, but leaves that combination
  // undefined. Only an explicit false is an error there.
  const explodesByDefault = style === 'form' || style === 'deepObject';

  return {
    name: location === 'header' ? name.toLowerCase() : name,
    location,
    required: location === 'path' || required === true,
    style,
    explode: explodesByDefault ? explode !== false : explode === true,
    allowEmptyValue: allowEmptyValue === true,
    allowReserved: allowReserved === true,
  };
}

function resolveDefaultStyle(location: string): 'simple' | 'form' {
  return location === 'path' || location === 'header' ? 'simple' : 'form';
}
