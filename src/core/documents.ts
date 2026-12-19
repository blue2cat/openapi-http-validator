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

/** A value with its document URL and JSON Pointer. */
export interface Located {
  readonly url: string;
  readonly pointer: string;
  readonly value: unknown;
}

/** Treat these documents as read-only. They may share objects with the caller. */
export interface Documents {
  readonly rootUrl: string;
  /** Keys are document URLs without fragments. */
  readonly byUrl: ReadonlyMap<string, unknown>;
}

export type DocumentOptions = Pick<ValidatorOptions, 'baseUrl' | 'readDocument'>;

/** Without `baseUrl`, this URN lets references like `#/components/schemas/Pet` resolve locally. */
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

export class DocumentError extends Error {
  override readonly name: string = 'DocumentError';
  readonly code: DocumentErrorCode;

  /** The document URL, with a JSON Pointer fragment if the error is inside the document. */
  readonly location: string;

  constructor(code: DocumentErrorCode, location: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.location = location;
  }
}

/** Checks references at startup and loads each external document once. */
export async function loadDocuments(
  spec: unknown,
  options: DocumentOptions = {},
): Promise<Documents> {
  const rootUrl = options.baseUrl === undefined ? ROOT_URN : normalizeBaseUrl(options.baseUrl);
  const documents = new Map<string, unknown>([[rootUrl, spec]]);

  // Expanding a map can create a missing target. Wait until the documents
  // stop changing before reporting unresolved references.
  while (true) {
    const { expansions, pending } = walkDocuments(documents, rootUrl);
    if (expansions.size === 0 && pending.missing.size === 0) {
      if (pending.error !== undefined) throw pending.error;
      return { rootUrl, byUrl: documents };
    }

    applyExpansions(documents, expansions);

    /* oxlint-disable-next-line no-await-in-loop -- the next pass needs the documents loaded here */
    await Promise.all(
      [...pending.missing].map(async ([url, from]) => {
        documents.set(url, await readDocument(options, url, from));
      }),
    );
  }
}

/** Follows a chain of Reference Objects. Returns `at` unchanged if it has no `$ref`. */
export function resolveReference(documents: Documents, at: Located): Located {
  // Without a loading pass, missing targets throw immediately.
  return resolveReferenceChain({ documents: documents.byUrl }, at) ?? at;
}

function normalizeBaseUrl(baseUrl: string): string {
  const url = resolveUrl(baseUrl);
  if (url === undefined) {
    throw new DocumentError('invalid_base_url', baseUrl, `baseUrl must be an absolute URL`);
  }
  return url;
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

interface References {
  readonly documents: ReadonlyMap<string, unknown>;
  readonly pending?: PendingReferences;
}

interface PendingReferences {
  /** Maps each missing URL to its first reference for error reporting. */
  readonly missing: Map<string, Located>;
  error?: DocumentError;
}

interface Expansion extends Located {
  readonly value: Readonly<Record<string, unknown>>;
}

interface Walk extends References {
  readonly pending: PendingReferences;
  /** A later schema may declare the `$id` that a reference uses. */
  readonly schemaReferences: SchemaReference[];
  readonly embeddedSchemas: Map<string, Located>;
  readonly anchors: Set<string>;
  readonly visited: Set<string>;
  readonly pendingSchemas: Map<string, SchemaReference[]>;
  readonly expansions: Map<string, Expansion>;
}

function walkDocuments(documents: ReadonlyMap<string, unknown>, rootUrl: string): Walk {
  const walk: Walk = {
    documents,
    pending: { missing: new Map() },
    schemaReferences: [],
    embeddedSchemas: new Map(),
    anchors: new Set(),
    visited: new Set(),
    pendingSchemas: new Map(),
    expansions: new Map(),
  };

  walkShape(walk, { url: rootUrl, pointer: '', value: documents.get(rootUrl) }, 'document');

  // Resolving a reference can add more references to this same queue.
  for (const reference of walk.schemaReferences) {
    walkSchemaReference(walk, reference);
  }

  const { missing } = walk.pending;
  for (const [url, references] of walk.pendingSchemas) {
    const [first] = references;
    if (first !== undefined && !missing.has(url)) missing.set(url, first.from);
  }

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

// EOV lets maps inherit entries through `$ref`. Local entries win unless
// the map is a Callback Reference Object, which ignores sibling fields.
function expandMap(walk: Walk, at: Located, shape: MapShape): Expansion | undefined {
  if (!isRecord(at.value)) return undefined;
  let current: Expansion = { ...at, value: at.value };
  if (!isReference(current.value)) return current;
  const chain = new Map<string, Expansion>();

  while (isReference(current.value)) {
    if (typeof shape.map === 'string' && !referenceable.has(shape.map)) {
      throw misplacedReferenceError(current);
    }

    const here = formatLocation(current);
    const done = walk.expansions.get(here);
    if (done !== undefined) {
      current = done;
      break;
    }
    if (chain.has(here)) throw cycleError(current);
    chain.set(here, current);

    const target = resolveReferenceTarget(walk, current, current.value.$ref);
    if (target === undefined) return undefined;
    if (!isRecord(target.value)) {
      throw new DocumentError('invalid_reference', here, `${here}: $ref must name a map`);
    }
    current = { ...target, value: target.value };
  }

  for (const [here, parent] of [...chain].toReversed()) {
    current = { ...parent, value: mergeEntries(current, parent.value, shape) };
    walk.expansions.set(here, current);
  }
  return current;
}

function mergeEntries(
  inherited: Expansion,
  ownEntries: Readonly<Record<string, unknown>>,
  shape: MapShape,
): Readonly<Record<string, unknown>> {
  const entries = new Map<string, unknown>();

  // Absolute references keep relative links in each entry tied to its original document.
  for (const key of Object.keys(inherited.value)) {
    if (shape.extensions && key.startsWith('x-')) continue;
    entries.set(key, { $ref: formatLocation(child(inherited, key)) });
  }

  if (!shape.referenceObject) {
    for (const [key, value] of Object.entries(ownEntries)) {
      if (key !== '$ref') entries.set(key, value);
    }
  }

  // Object.fromEntries preserves `__proto__` as an ordinary key.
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

  if (schemaUrl !== undefined) {
    walk.embeddedSchemas.set(schemaUrl, at);
    const pending = walk.pendingSchemas.get(schemaUrl);

    if (pending !== undefined) {
      for (const reference of pending) walk.schemaReferences.push(reference);
      walk.pendingSchemas.delete(schemaUrl);
    }
  }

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
  // For files like standalone parameter maps, we may only recognize an
  // anchor when we visit the parameter that contains it.
  if (!isPointer(fragment) && walk.anchors.has(`${url}#${fragment}`)) return;

  const embedded = walk.embeddedSchemas.get(url);
  if (embedded === undefined && !walk.documents.has(url)) {
    // A later local reference may reveal an embedded schema with this URL.
    const pending = walk.pendingSchemas.get(url);
    if (pending === undefined) walk.pendingSchemas.set(url, [reference]);
    else pending.push(reference);
    return;
  }

  const resource = embedded ?? { url, pointer: '', value: walk.documents.get(url) };
  let target: Located | undefined;

  if (isPointer(fragment)) {
    target = resolvePointer(resource, fragment);
  } else {
    target = resolveAnchor(resource, fragment);
  }

  if (target === undefined || target.value === undefined) {
    const { pending } = walk;
    pending.error ??= unresolvedError(from, ref);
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

// Apply ancestor `$id` values here. walkSchema applies the schema's own `$id`.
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

// A file can contain a schema or a whole OpenAPI document. In either case,
// only search schemas so an example cannot define an anchor.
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
  const { pending } = references;

  if (!references.documents.has(url)) {
    if (pending === undefined) throw unresolvedError(from, ref);
    if (!pending.missing.has(url)) pending.missing.set(url, from);
    return undefined;
  }

  // EOV accepts `#components/parameters/id` without the leading slash.
  const pointer = isPointer(fragment) ? fragment : `/${fragment}`;
  const value = evaluatePointer(references.documents.get(url), pointer);

  if (value !== undefined) return { url, pointer, value };

  if (pending === undefined) throw unresolvedError(from, ref);
  pending.error ??= unresolvedError(from, ref);

  return undefined;
}

function checkPathItemSiblings(at: Located): void {
  if (!isRecord(at.value)) return;

  const siblings = Object.keys(at.value).filter(
    (key) => !['$ref', 'summary', 'description'].includes(key) && !key.startsWith('x-'),
  );

  if (siblings.length === 0) return;

  // EOV merges Path Item fields. OpenAPI leaves conflicts undefined, so we
  // reject these siblings before a merge could discard an operation.
  throw new DocumentError(
    'reference_siblings',
    formatLocation(at),
    `${formatLocation(at)}: a Path Item with $ref can't also have ${siblings.join(', ')}. Move them into the Path Item it names`,
  );
}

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

function applyExpansions(
  documents: Map<string, unknown>,
  expansions: ReadonlyMap<string, Expansion>,
): void {
  // Replacing a parent after its children would undo their changes.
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

  // A computed key keeps `__proto__` from changing the object's prototype.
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

// EOV follows references even here. Silently skipping one could leave
// part of the request unvalidated.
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

function resolveUrl(ref: string, base?: string): string | undefined {
  const url = parseUrl(ref, base);
  if (url === undefined) return undefined;
  url.hash = '';
  return url.href;
}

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
