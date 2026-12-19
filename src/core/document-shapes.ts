export type ObjectKind =
  | 'document'
  | 'components'
  | 'pathItem'
  | 'operation'
  | 'parameter'
  | 'header'
  | 'requestBody'
  | 'response'
  | 'mediaType'
  | 'encoding'
  | 'securityScheme';

export interface MapShape {
  readonly map: Shape;
  /** Skip keys that start with `x-` when this map allows extensions. */
  readonly extensions?: boolean;
  /** Ignore sibling fields when `$ref` replaces the entire map. */
  readonly referenceObject?: boolean;
}

export type Shape = ObjectKind | 'schema' | { readonly list: Shape } | MapShape;

const callback: MapShape = { map: 'pathItem', extensions: true, referenceObject: true };
const headers: MapShape = { map: 'header' };
const content: MapShape = { map: 'mediaType' };
const parameters: Shape = { list: 'parameter' };

// Only follow references in the fields listed here. Examples and extensions can
// contain literal `$ref` keys.
export const fields: Readonly<Record<ObjectKind, Readonly<Record<string, Shape>>>> = {
  document: {
    paths: { map: 'pathItem', extensions: true },
    webhooks: { map: 'pathItem' },
    components: 'components',
  },
  components: {
    schemas: { map: 'schema' },
    responses: { map: 'response' },
    parameters: { map: 'parameter' },
    requestBodies: { map: 'requestBody' },
    headers,
    securitySchemes: { map: 'securityScheme' },
    callbacks: { map: callback },
    pathItems: { map: 'pathItem' },
  },
  pathItem: {
    parameters,
    get: 'operation',
    put: 'operation',
    post: 'operation',
    delete: 'operation',
    options: 'operation',
    head: 'operation',
    patch: 'operation',
    trace: 'operation',
  },
  operation: {
    parameters,
    requestBody: 'requestBody',
    responses: { map: 'response', extensions: true },
    callbacks: { map: callback },
  },
  parameter: { schema: 'schema', content },
  header: { schema: 'schema', content },
  requestBody: { content },
  response: { headers, content },
  mediaType: { schema: 'schema', encoding: { map: 'encoding' } },
  encoding: { headers },
  securityScheme: {},
};

export const referenceable: ReadonlySet<Shape> = new Set<Shape>([
  'schema',
  'pathItem',
  'parameter',
  'header',
  'requestBody',
  'response',
  'securityScheme',
]);

export const subschemas: readonly string[] = [
  'additionalItems',
  'additionalProperties',
  'allOf',
  'anyOf',
  'contains',
  'contentSchema',
  'else',
  'if',
  'items',
  'not',
  'oneOf',
  'prefixItems',
  'propertyNames',
  'then',
  'unevaluatedItems',
  'unevaluatedProperties',
];
export const subschemaMaps: readonly string[] = [
  '$defs',
  'definitions',
  'dependencies',
  'dependentSchemas',
  'patternProperties',
  'properties',
];
