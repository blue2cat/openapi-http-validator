import {
  fields,
  type MapShape,
  type ObjectKind,
  referenceable,
  type Shape,
  subschemas,
  subschemaMaps,
} from './document-shapes.ts';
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
 * Loads each referenced document once. Checks references at startup and
 * leaves literal values such as examples and extensions untouched.
 */
export async function loadDocuments(
  spec: unknown,
  options: DocumentOptions = {},
): Promise<Documents> {
  const rootUrl = options.baseUrl === undefined ? ROOT_URN : normalizeBaseUrl(options.baseUrl);
  const documents = new Map<string, unknown>([[rootUrl, spec]]);
  // A pointer may become valid after a map expands. Report missing targets
  // only once a pass leaves the documents unchanged.
  for (;;) {
    const walk = walkDocuments(documents, rootUrl);
    if (walk.expansions.size === 0 && walk.missing.size === 0) {
      const [error] = walk.unresolved;
      if (error !== undefined) throw error;
      return { rootUrl, byUrl: documents };
    }

    applyExpansions(documents, walk.expansions);
    /* oxlint-disable-next-line no-await-in-loop -- each pass needs the documents the last one found */
    await Promise.all(
      [...walk.missing].map(async ([url, from]) => {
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
  /** Resolve these after collecting $ids, which may be declared later. */
  readonly schemaReferences: SchemaReference[];
  readonly embeddedSchemas: Map<string, Located>;
  readonly anchors: Set<string>;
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
    schemaReferences: [],
    embeddedSchemas: new Map(),
    anchors: new Set(),
    unresolved,
    visited: new Set(),
    expanding: new Set(),
    expansions: new Map(),
  };
  walkShape(walk, { url: rootUrl, pointer: '', value: documents.get(rootUrl) }, 'document');
  // Following a reference can append more references to the queue.
  for (const reference of walk.schemaReferences) walkSchemaReference(walk, reference);
  return walk;
}

function walkShape(walk: Walk, at: Located, shape: Shape): void {
  if (shape === 'schema') {
    walkSchema(walk, at, resolveSchemaBase(walk.documents.get(at.url), at));
    return;
  }

  const target = resolveShape(walk, at, shape);
  if (target === undefined) return;
  if (typeof shape === 'string' && !markVisited(walk, shape, target)) return;
  for (const [field, fieldShape] of childFields(target, shape)) {
    walkShape(walk, field, fieldShape);
  }
}

type OpenApiShape = Exclude<Shape, 'schema'>;

function resolveShape(walk: Walk, at: Located, shape: OpenApiShape): Located | undefined {
  if (typeof shape !== 'string' && 'map' in shape) return expandMap(walk, at, shape);
  if (typeof shape === 'string' && referenceable.has(shape)) {
    return resolveReferenceChain(walk, at, shape);
  }
  if (isReference(at.value)) throw misplacedReferenceError(at);
  return at;
}

function* childFields(at: Located, shape: OpenApiShape): Generator<[Located, Shape]> {
  if (typeof shape !== 'string' && 'list' in shape) {
    if (!isList(at.value)) return;
    for (const index of at.value.keys()) yield [child(at, index), shape.list];
    return;
  }
  if (!isRecord(at.value)) return;
  if (typeof shape === 'string') {
    for (const [key, field] of Object.entries(fields[shape])) {
      if (Object.hasOwn(at.value, key)) yield [child(at, key), field];
    }
    return;
  }
  for (const key of Object.keys(at.value)) {
    if (shape.extensions && key.startsWith('x-')) continue;
    yield [child(at, key), shape.map];
  }
}

/**
 * EOV allows a map to inherit entries through `$ref`. Absolute references
 * preserve each inherited entry's base URL. Local entries take precedence.
 * Callback Reference Objects ignore siblings instead.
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
    const target = resolveReferenceTarget(walk, at, ownEntries.$ref);
    if (target === undefined) return undefined;
    if (!isRecord(target.value)) {
      throw new DocumentError('invalid_reference', here, `${here}: $ref must name a map`);
    }
    const inherited = expandMap(walk, target, shape);
    if (inherited === undefined) return undefined;

    const value = mergeEntries(inherited, ownEntries, shape);
    const expansion = { ...at, value };
    walk.expansions.set(here, expansion);
    return expansion;
  } finally {
    walk.expanding.delete(here);
  }
}

function mergeEntries(
  inherited: Expansion,
  ownEntries: Readonly<Record<string, unknown>>,
  shape: MapShape,
): Readonly<Record<string, unknown>> {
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
  // fromEntries keeps a __proto__ key as an own property.
  return Object.fromEntries(entries);
}

interface SchemaReference {
  readonly from: Located;
  readonly ref: string;
  readonly url: string;
  readonly fragment: string;
}

function walkSchema(walk: Walk, at: Located, inheritedBase: string): void {
  if (!isRecord(at.value) || !markVisited(walk, 'schema', at)) return;
  const id = own(at.value, '$id');
  const schemaUrl = typeof id === 'string' ? resolveUrl(id, inheritedBase) : undefined;
  if (schemaUrl !== undefined) walk.embeddedSchemas.set(schemaUrl, at);
  const base = schemaUrl ?? inheritedBase;
  for (const keyword of ['$anchor', '$dynamicAnchor']) {
    const name = own(at.value, keyword);
    if (typeof name === 'string') walk.anchors.add(`${base}#${name}`);
  }

  const ref = readReference(at);
  if (ref !== undefined) {
    walk.schemaReferences.push({ from: at, ref, ...parseReference(ref, base, at) });
  }
  for (const schema of childSchemas(at)) walkSchema(walk, schema, base);
}

function* childSchemas(at: Located): Generator<Located> {
  if (!isRecord(at.value)) return;
  for (const keyword of subschemas) {
    if (!Object.hasOwn(at.value, keyword)) continue;
    const schema = child(at, keyword);
    if (isList(schema.value)) {
      for (const index of schema.value.keys()) yield child(schema, index);
    } else {
      yield schema;
    }
  }
  for (const keyword of subschemaMaps) {
    if (!Object.hasOwn(at.value, keyword)) continue;
    const map = child(at, keyword);
    if (!isRecord(map.value)) continue;
    for (const key of Object.keys(map.value)) yield child(map, key);
  }
}

function walkSchemaReference(walk: Walk, reference: SchemaReference): void {
  const { url, fragment, from, ref } = reference;
  // A partial document (e.g. a parameter map) only has a known shape
  // where we have already walked it.
  if (!isPointer(fragment) && walk.anchors.has(`${url}#${fragment}`)) return;

  const embedded = walk.embeddedSchemas.get(url);
  if (embedded === undefined && !walk.documents.has(url)) {
    walk.onMissing(url, from);
    return;
  }

  const resource = embedded ?? { url, pointer: '', value: walk.documents.get(url) };
  const target = isPointer(fragment)
    ? resolvePointer(resource, fragment)
    : resolveAnchor(resource, fragment);
  if (target === undefined || target.value === undefined) {
    walk.onUnresolved(unresolvedError(from, ref));
    return;
  }
  const document = walk.documents.get(target.url);
  walkSchema(walk, target, resolveSchemaBase(document, target));
}

function resolvePointer(resource: Located, pointer: string): Located {
  return {
    url: resource.url,
    pointer: resource.pointer + pointer,
    value: evaluatePointer(resource.value, pointer),
  };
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

// An external resource can be a standalone schema or an OpenAPI document.
// Search only schema positions so literal data cannot supply an anchor.
function resolveAnchor(resource: Located, name: string): Located | undefined {
  const direct = findSchemaAnchor(resource, name);
  if (direct !== undefined || resource.pointer !== '') return direct;
  for (const schema of documentSchemas(resource, 'document')) {
    if (hasSchemaId(schema)) continue;
    const target = findSchemaAnchor(schema, name);
    if (target !== undefined) return target;
  }
  return undefined;
}

function* documentSchemas(at: Located, shape: Shape): Generator<Located> {
  if (shape === 'schema') {
    yield at;
    return;
  }
  if (isReference(at.value)) return;
  for (const [field, fieldShape] of childFields(at, shape)) {
    yield* documentSchemas(field, fieldShape);
  }
}

function hasSchemaId(at: Located): boolean {
  return isRecord(at.value) && typeof own(at.value, '$id') === 'string';
}

function findSchemaAnchor(at: Located, name: string): Located | undefined {
  if (!isRecord(at.value)) return undefined;
  if (own(at.value, '$anchor') === name || own(at.value, '$dynamicAnchor') === name) return at;
  for (const schema of childSchemas(at)) {
    if (hasSchemaId(schema)) continue;
    const found = findSchemaAnchor(schema, name);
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
  while (current !== undefined) {
    const ref = readReference(current);
    if (ref === undefined) return current;
    if (kind === 'pathItem') checkPathItemSiblings(current);
    const here = formatLocation(current);
    if (seen.has(here)) throw cycleError(current);
    seen.add(here);
    current = resolveReferenceTarget(references, current, ref);
  }
  return undefined;
}

function readReference(at: Located): string | undefined {
  if (!isRecord(at.value) || !Object.hasOwn(at.value, '$ref')) return undefined;
  const ref = at.value.$ref;
  if (typeof ref === 'string') return ref;
  const here = formatLocation(at);
  throw new DocumentError('invalid_reference', here, `${here}: $ref must be a string`);
}

function resolveReferenceTarget(
  references: References,
  from: Located,
  ref: string,
): Located | undefined {
  const { url, fragment } = parseReference(ref, from.url, from);
  if (!references.documents.has(url)) {
    references.onMissing(url, from);
    return undefined;
  }
  // OpenAPI objects have no anchors, so `#components/parameters/id` can only
  // mean a pointer with its `/` missing. EOV accepts it.
  const pointer = isPointer(fragment) ? fragment : `/${fragment}`;
  const value = evaluatePointer(references.documents.get(url), pointer);
  if (value !== undefined) return { url, pointer, value };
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
  if (target === undefined || fragment === undefined || /~(?![01])/.test(fragment)) {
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
  documents: Map<string, unknown>,
  expansions: ReadonlyMap<string, Expansion>,
): void {
  // A parent pointer is always shorter. Apply it before copying in its children.
  const ordered = [...expansions.values()].toSorted((a, b) => a.pointer.length - b.pointer.length);
  for (const { url, pointer, value } of ordered) {
    documents.set(url, replaceAt(documents.get(url), parsePointer(pointer), value));
  }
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
