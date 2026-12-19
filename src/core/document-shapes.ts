// The parts of the OpenAPI 3.0 and 3.1 structure that can hold a `$ref`.
// Fields not listed here, such as `example` and `x-*`, are never walked.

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
  /** `x-` keys are extensions, not entries. */
  readonly extensions?: boolean;
  /** A `$ref` here is a Reference Object, so the keys beside it are ignored. */
  readonly referenceObject?: boolean;
}

export type Shape = ObjectKind | 'schema' | { readonly list: Shape } | MapShape;

const callback: MapShape = { map: 'pathItem', extensions: true, referenceObject: true };
const headers: MapShape = { map: 'header' };
const content: MapShape = { map: 'mediaType' };
const parameters: Shape = { list: 'parameter' };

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

// What a Reference Object can stand in for, besides callbacks.
export const referenceable: ReadonlySet<Shape> = new Set<Shape>([
  'schema',
  'pathItem',
  'parameter',
  'header',
  'requestBody',
  'response',
  'securityScheme',
]);

// Keywords whose values are subschemas or lists of them, then maps of them.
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
