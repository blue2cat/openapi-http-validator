import {
  appendPointer,
  encodePointerFragment,
  evaluatePointer,
  parsePointer,
} from './json-pointer.ts';
import type { ValidatorOptions } from './types.ts';

/** A value and where it is: its document's URL and a JSON Pointer within that document. */
export interface Located {
  readonly url: string;
  readonly pointer: string;
  readonly value: unknown;
}

/**
 * Every document the spec reaches, each loaded once. A document is either
 * the caller's own object or a copy with map-level `$ref`s expanded, so it
 * may be shared with the caller: never modify one.
 */
export interface Documents {
  /** `baseUrl` without its fragment, or {@link ROOT_URN} when there's none. */
  readonly rootUrl: string;
  /** By URL, without a fragment. */
  readonly byUrl: ReadonlyMap<string, unknown>;
}

export type DocumentOptions = Pick<ValidatorOptions, 'baseUrl' | 'readDocument'>;

/** The root document's URL when `baseUrl` isn't given. Only fragment `$ref`s resolve against it. */
export const ROOT_URN = 'urn:openapi-http-validator:root';

export type DocumentErrorCode =
  | 'invalid_base_url'
  | 'invalid_reference'
  | 'missing_base_url'
  | 'missing_reader'
  | 'read_failed'
  | 'reference_cycle'
  | 'reference_siblings'
  | 'unresolved_reference';

/** A document that can't be loaded, or a `$ref` that can't be followed. */
export class DocumentError extends Error {
  override readonly name: string = 'DocumentError';
  readonly code: DocumentErrorCode;
  /** Where the problem is: a URL, with a JSON Pointer fragment when it's inside a document. */
  readonly location: string;

  constructor(code: DocumentErrorCode, location: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.location = location;
  }
}

/**
 * Loads `spec` and every document its `$ref`s reach, calling `readDocument`
 * at most once per URL. Only follows `$ref`s where the OpenAPI document
 * structure allows one, so `example` values and extensions are never read,
 * and rejects a `$ref` in place of an object that can't be one, such as an
 * Operation. Every reference is checked here, so a broken one fails at
 * startup.
 */
export async function loadDocuments(
  spec: unknown,
  options: DocumentOptions = {},
): Promise<Documents> {
  const rootUrl = options.baseUrl === undefined ? ROOT_URN : normalizeBaseUrl(options.baseUrl);
  const documents = new Map<string, unknown>([[rootUrl, spec]]);
  const expansions = new Map<string, Expansion>();
  // Each pass walks the documents as expanded so far. It may find documents
  // to read, or maps to expand that a `$ref` points into, so repeat until a
  // pass finds neither. Only then is a `$ref` that names nothing an error.
  for (;;) {
    const byUrl = applyExpansions(documents, expansions);
    const walk = walkDocuments(byUrl, rootUrl);
    for (const [location, expansion] of walk.expansions) expansions.set(location, expansion);
    const missing = new Map(walk.missing);
    for (const [url, from] of walk.missingForSchemas) {
      if (!walk.embeddedIds.has(url) && !missing.has(url)) missing.set(url, from);
    }
    if (missing.size === 0 && walk.expansions.size === 0) {
      if (walk.unresolved[0]) throw walk.unresolved[0];
      return { rootUrl, byUrl };
    }
    /* oxlint-disable-next-line no-await-in-loop -- each pass needs the documents the last one found */
    await Promise.all(
      [...missing].map(async ([url, from]) => {
        documents.set(url, await readDocument(options, url, from));
      }),
    );
  }
}

/**
 * Follows a Reference Object, and any it points to, to the object it names.
 * Returns `at` itself when it isn't a reference.
 */
export function resolveReference(documents: Documents, at: Located): Located {
  const strict: References = {
    documents: documents.byUrl,
    onMissing: (url, from) => {
      throw new DocumentError(
        'unresolved_reference',
        formatLocation(from),
        `${formatLocation(from)}: ${url} wasn't loaded`,
      );
    },
    onUnresolved: (error) => {
      throw error;
    },
  };
  // The callbacks throw, so this always finds the target.
  return resolveReferenceChain(strict, at) ?? at;
}

function normalizeBaseUrl(baseUrl: string): string {
  const url = parseUrl(baseUrl);
  if (url === undefined) {
    throw new DocumentError('invalid_base_url', baseUrl, `baseUrl must be an absolute URL`);
  }
  url.hash = '';
  return url.href;
}

async function readDocument(
  options: DocumentOptions,
  url: string,
  from: Located,
): Promise<unknown> {
  if (options.readDocument === undefined) {
    throw new DocumentError(
      'missing_reader',
      formatLocation(from),
      `${formatLocation(from)} refers to ${url}, which needs the readDocument option`,
    );
  }
  try {
    return await options.readDocument(url);
  } catch (cause) {
    throw new DocumentError('read_failed', url, `Couldn't read ${url}`, { cause });
  }
}

// The parts of the OpenAPI 3.0 and 3.1 structure that can hold a `$ref`.
// Fields not listed here, such as `example` and `x-*`, are never walked.

type ObjectKind =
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

interface MapShape {
  readonly map: Shape;
  /** `x-` keys are extensions, not entries. */
  readonly extensions?: boolean;
  /** A `$ref` here is a Reference Object, so the keys beside it are ignored. */
  readonly referenceObject?: boolean;
}

type Shape = ObjectKind | 'schema' | { readonly list: Shape } | MapShape;

const callback: MapShape = { map: 'pathItem', extensions: true, referenceObject: true };
const headers: MapShape = { map: 'header' };
const content: MapShape = { map: 'mediaType' };
const parameters: Shape = { list: 'parameter' };

const fields: Readonly<Record<ObjectKind, Readonly<Record<string, Shape>>>> = {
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
const referenceable: ReadonlySet<Shape> = new Set<Shape>([
  'schema',
  'pathItem',
  'parameter',
  'header',
  'requestBody',
  'response',
  'securityScheme',
]);

// Keywords whose values are subschemas or lists of them, then maps of them.
const subschemas = [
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
] as const;
const subschemaMaps = [
  '$defs',
  'definitions',
  'dependencies',
  'dependentSchemas',
  'patternProperties',
  'properties',
] as const;

/** Where `$ref`s are looked up, and what happens when one can't be followed yet. */
interface References {
  readonly documents: ReadonlyMap<string, unknown>;
  readonly onMissing: (url: string, from: Located) => void;
  readonly onUnresolved: (error: DocumentError) => void;
}

/** A map whose `$ref` was replaced with the entries it names. */
interface Expansion extends Located {
  readonly value: Readonly<Record<string, unknown>>;
}

interface Walk extends References {
  /** Documents to read next, each with the first place that refers to it. */
  readonly missing: Map<string, Located>;
  /** The same for schema `$ref`s, which may name a schema `$id` instead. */
  readonly missingForSchemas: Map<string, Located>;
  /** Schema `$id`s: schema `$ref`s to these aren't to documents. */
  readonly embeddedIds: Set<string>;
  readonly unresolved: DocumentError[];
  readonly visited: Set<string>;
  /** Maps whose `$ref` is being expanded, to catch cycles. */
  readonly expanding: Set<string>;
  /** New expansions, by location. */
  readonly expansions: Map<string, Expansion>;
}

function walkDocuments(documents: ReadonlyMap<string, unknown>, rootUrl: string): Walk {
  const missing = new Map<string, Located>();
  const unresolved: DocumentError[] = [];
  const walk: Walk = {
    documents,
    onMissing: (url, from) => {
      if (!missing.has(url)) missing.set(url, from);
    },
    onUnresolved: (error) => unresolved.push(error),
    missing,
    missingForSchemas: new Map(),
    embeddedIds: new Set(),
    unresolved,
    visited: new Set(),
    expanding: new Set(),
    expansions: new Map(),
  };
  walkObject(walk, { url: rootUrl, pointer: '', value: documents.get(rootUrl) }, 'document');
  return walk;
}

function walkShape(walk: Walk, at: Located, shape: Shape): void {
  if (shape === 'schema') {
    walkSchema(walk, at, resolveSchemaBase(walk.documents.get(at.url), at));
  } else if (typeof shape === 'string') {
    walkObject(walk, at, shape);
  } else if ('list' in shape) {
    if (isReference(at.value)) throw misplacedReferenceError(at);
    if (!isList(at.value)) return;
    for (const index of at.value.keys()) walkShape(walk, child(at, index), shape.list);
  } else {
    walkMap(walk, at, shape);
  }
}

function walkObject(walk: Walk, at: Located, kind: ObjectKind): void {
  const isReferenceable = referenceable.has(kind);
  if (!isReferenceable && isReference(at.value)) throw misplacedReferenceError(at);
  const target = isReferenceable ? resolveReferenceChain(walk, at, kind) : at;
  if (target === undefined || !isRecord(target.value)) return;
  if (!markVisited(walk, kind, target)) return;
  for (const [key, shape] of Object.entries(fields[kind])) {
    if (Object.hasOwn(target.value, key)) walkShape(walk, child(target, key), shape);
  }
}

function walkMap(walk: Walk, at: Located, shape: MapShape): void {
  const map = expandMap(walk, at, shape);
  if (map === undefined) return;
  for (const key of Object.keys(map.value)) {
    if (shape.extensions && key.startsWith('x-')) continue;
    walkShape(walk, child(map, key), shape.map);
  }
}

/**
 * Expands a `$ref` inside a map of named items, such as
 * `components.schemas`, into one Reference Object per entry of the map it
 * names; the map's own entries win. OpenAPI doesn't allow a `$ref` there,
 * but json-schema-ref-parser, and so EOV, merges it. Absolute `$ref`s
 * keep each entry resolving against its own document. A Callback Reference
 * Object expands the same way, without the keys beside its `$ref`.
 */
function expandMap(walk: Walk, at: Located, shape: MapShape): Expansion | undefined {
  if (!isRecord(at.value)) return undefined;
  const ownEntries = at.value;
  if (!isReference(ownEntries)) return { ...at, value: ownEntries };
  const takesReferences = typeof shape.map === 'object' || referenceable.has(shape.map);
  if (!takesReferences) throw misplacedReferenceError(at);

  const here = formatLocation(at);
  const done = walk.expansions.get(here);
  if (done !== undefined) return done;
  if (walk.expanding.has(here)) throw cycleError(at);
  walk.expanding.add(here);
  try {
    const target = resolveReferenceTarget(walk, at);
    if (target === undefined) return undefined;
    if (!isRecord(target.value)) {
      throw new DocumentError('invalid_reference', here, `${here}: $ref must name a map`);
    }
    const inherited = expandMap(walk, target, shape);
    if (inherited === undefined) return undefined;

    const entries = new Map<string, unknown>();
    for (const key of Object.keys(inherited.value)) {
      if (shape.extensions && key.startsWith('x-')) continue;
      entries.set(key, { $ref: formatLocation(child(inherited, key)) });
    }
    if (!shape.referenceObject) {
      for (const [key, value] of Object.entries(ownEntries)) {
        if (key !== '$ref') entries.set(key, value);
      }
    }
    // fromEntries keeps a `__proto__` key as an own property.
    const expansion: Expansion = { ...at, value: Object.fromEntries(entries) };
    walk.expansions.set(here, expansion);
    return expansion;
  } finally {
    walk.expanding.delete(here);
  }
}

function walkSchema(walk: Walk, at: Located, inheritedBase: string): void {
  if (!isRecord(at.value) || !markVisited(walk, 'schema', at)) return;
  const schema = at.value;
  let base = inheritedBase;
  const id = own(schema, '$id');
  if (typeof id === 'string') {
    base = resolveUrl(id, base) ?? base;
    walk.embeddedIds.add(base);
  }
  const ref = own(schema, '$ref');
  if (typeof ref === 'string') walkSchemaReference(walk, at, ref, base);

  for (const keyword of subschemas) {
    const value = own(schema, keyword);
    if (!isList(value)) {
      walkSchema(walk, child(at, keyword), base);
      continue;
    }
    for (const index of value.keys()) walkSchema(walk, child(child(at, keyword), index), base);
  }
  for (const keyword of subschemaMaps) {
    const map = child(at, keyword);
    if (!isRecord(map.value)) continue;
    for (const key of Object.keys(map.value)) walkSchema(walk, child(map, key), base);
  }
}

// Ajv resolves schema `$ref`s itself. This finds the documents they need
// and checks that fragments name something.
function walkSchemaReference(walk: Walk, at: Located, ref: string, base: string): void {
  const { url, fragment } = parseReference(ref, base, at);
  if (!walk.documents.has(url)) {
    if (!walk.missingForSchemas.has(url)) walk.missingForSchemas.set(url, at);
    return;
  }
  const document = walk.documents.get(url);
  const target = isPointer(fragment)
    ? { url, pointer: fragment, value: evaluatePointer(document, fragment) }
    : resolveAnchor({ url, pointer: '', value: document }, fragment);
  if (target === undefined || target.value === undefined) {
    // Under an `$id`, the fragment is relative to that schema; leave it to Ajv.
    if (base === at.url) walk.onUnresolved(unresolvedError(at, ref));
    return;
  }
  walkSchema(walk, target, resolveSchemaBase(document, target));
}

/**
 * The base URI for a schema's `$ref`s: its document's URL, changed by each
 * `$id` above it, as Ajv works it out. The schema's own `$id` isn't
 * included.
 */
function resolveSchemaBase(document: unknown, at: Located): string {
  let base = at.url;
  let value = document;
  for (const token of parsePointer(at.pointer)) {
    const id = isRecord(value) ? own(value, '$id') : undefined;
    if (typeof id === 'string') base = resolveUrl(id, base) ?? base;
    value = isRecord(value) || isList(value) ? own(value, token) : undefined;
  }
  return base;
}

/**
 * Finds the schema whose `$anchor` or `$dynamicAnchor` is `name`. As Ajv
 * does, it looks anywhere in the document but inside a nested `$id`, whose
 * anchors are its own.
 */
function resolveAnchor(at: Located, name: string): Located | undefined {
  if (!isRecord(at.value) && !isList(at.value)) return undefined;
  if (isRecord(at.value)) {
    if (at.pointer !== '' && typeof own(at.value, '$id') === 'string') return undefined;
    if (own(at.value, '$anchor') === name || own(at.value, '$dynamicAnchor') === name) return at;
  }
  for (const key of Object.keys(at.value)) {
    const found = resolveAnchor(child(at, key), name);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
 * Follows a chain of Reference Objects. Returns `undefined` when one can't
 * be followed yet: `references` has been told why.
 */
function resolveReferenceChain(
  references: References,
  at: Located,
  kind?: ObjectKind,
): Located | undefined {
  const seen = new Set<string>();
  let current: Located | undefined = at;
  while (current !== undefined && isReference(current.value)) {
    if (kind === 'pathItem') checkPathItemSiblings(current);
    const here = formatLocation(current);
    if (seen.has(here)) throw cycleError(current);
    seen.add(here);
    current = resolveReferenceTarget(references, current);
  }
  return current;
}

/** One step: the value a Reference Object's `$ref` names. */
function resolveReferenceTarget(references: References, from: Located): Located | undefined {
  if (!isReference(from.value)) return undefined;
  const ref = from.value.$ref;
  const { url, fragment } = parseReference(ref, from.url, from);
  if (!references.documents.has(url)) {
    references.onMissing(url, from);
    return undefined;
  }
  if (!isPointer(fragment)) {
    throw new DocumentError(
      'invalid_reference',
      formatLocation(from),
      `${formatLocation(from)}: $ref '${ref}' must end in a JSON Pointer fragment`,
    );
  }
  const value = evaluatePointer(references.documents.get(url), fragment);
  if (value !== undefined) return { url, pointer: fragment, value };
  references.onUnresolved(unresolvedError(from, ref));
  return undefined;
}

function checkPathItemSiblings(at: Located): void {
  if (!isRecord(at.value)) return;
  const siblings = Object.keys(at.value).filter(
    (key) => !['$ref', 'summary', 'description'].includes(key) && !key.startsWith('x-'),
  );
  if (siblings.length === 0) return;
  // OpenAPI leaves the result undefined, and EOV merges. Failing is the safe
  // choice, and it can still be relaxed later.
  throw new DocumentError(
    'reference_siblings',
    formatLocation(at),
    `${formatLocation(at)}: a Path Item with $ref can't also have ${siblings.join(', ')}. Move them into the Path Item it names`,
  );
}

/** Splits a `$ref` into its document URL and its percent-decoded fragment. */
function parseReference(
  ref: string,
  base: string,
  from: Located,
): { readonly url: string; readonly fragment: string } {
  if (base === ROOT_URN && !ref.startsWith('#') && parseUrl(ref) === undefined) {
    throw new DocumentError(
      'missing_base_url',
      formatLocation(from),
      `${formatLocation(from)}: the relative $ref '${ref}' needs the baseUrl option`,
    );
  }
  const target = parseUrl(ref, base);
  const fragment = target === undefined ? undefined : decodeFragment(target.hash);
  if (target === undefined || fragment === undefined) {
    throw new DocumentError(
      'invalid_reference',
      formatLocation(from),
      `${formatLocation(from)}: $ref '${ref}' isn't a valid URI reference`,
    );
  }
  target.hash = '';
  return { url: target.href, fragment };
}

/** Puts each expanded map in place, copying only the objects on the way to it. */
function applyExpansions(
  documents: ReadonlyMap<string, unknown>,
  expansions: ReadonlyMap<string, Expansion>,
): ReadonlyMap<string, unknown> {
  const byUrl = new Map(documents);
  // Shallower first, so a deeper expansion is copied into the shallower one's result.
  const ordered = [...expansions.values()].toSorted(
    (a, b) => parsePointer(a.pointer).length - parsePointer(b.pointer).length,
  );
  for (const { url, pointer, value } of ordered) {
    byUrl.set(url, replaceAt(byUrl.get(url), parsePointer(pointer), value));
  }
  return byUrl;
}

function replaceAt(value: unknown, tokens: readonly string[], replacement: unknown): unknown {
  const [token, ...rest] = tokens;
  if (token === undefined) return replacement;
  if (isList(value)) {
    const copy = [...value];
    copy[Number(token)] = replaceAt(copy[Number(token)], rest, replacement);
    return copy;
  }
  if (!isRecord(value)) return value;
  // A computed key, unlike `__proto__:`, defines an own property.
  return { ...value, [token]: replaceAt(own(value, token), rest, replacement) };
}

function markVisited(walk: Walk, kind: string, at: Located): boolean {
  const key = `${kind} ${formatLocation(at)}`;
  if (walk.visited.has(key)) return false;
  walk.visited.add(key);
  return true;
}

function child(at: Located, key: string | number): Located {
  const value = isRecord(at.value) || isList(at.value) ? own(at.value, String(key)) : undefined;
  return { url: at.url, pointer: appendPointer(at.pointer, key), value };
}

function formatLocation({ url, pointer }: Pick<Located, 'url' | 'pointer'>): string {
  return `${url}#${encodePointerFragment(pointer)}`;
}

function cycleError(at: Located): DocumentError {
  const here = formatLocation(at);
  return new DocumentError('reference_cycle', here, `${here}: $ref leads back to itself`);
}

// json-schema-ref-parser, and so EOV, follows a `$ref` anywhere. Ignoring
// one would leave what it names unvalidated, so reject it.
function misplacedReferenceError(at: Located): DocumentError {
  const here = formatLocation(at);
  return new DocumentError('invalid_reference', here, `${here}: OpenAPI allows no $ref here`);
}

function unresolvedError(from: Located, ref: string): DocumentError {
  const here = formatLocation(from);
  return new DocumentError('unresolved_reference', here, `${here}: $ref '${ref}' names nothing`);
}

function parseUrl(ref: string, base?: string): URL | undefined {
  try {
    return new URL(ref, base);
  } catch {
    return undefined;
  }
}

function resolveUrl(ref: string, base: string): string | undefined {
  const url = parseUrl(ref, base);
  if (url === undefined) return undefined;
  url.hash = '';
  return url.href;
}

/** `undefined` when the percent-encoding is malformed. */
function decodeFragment(hash: string): string | undefined {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return undefined;
  }
}

function isPointer(fragment: string): boolean {
  return fragment === '' || fragment.startsWith('/');
}

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isReference(value: unknown): value is { readonly $ref: string } {
  return isRecord(value) && typeof own(value, '$ref') === 'string';
}

function own(value: object, key: string): unknown {
  return Object.hasOwn(value, key) ? (Reflect.get(value, key) as unknown) : undefined;
}
