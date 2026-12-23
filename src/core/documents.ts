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
  readonly slashlessPointers: boolean;
  readonly rootUrl: string;
  /** Schema entry points reached through OpenAPI fields or references. */
  readonly schemaEntries: readonly SchemaEntry[];
  /** Resolved schema references keyed by the location of the referring schema. */
  readonly schemaTargets: ReadonlyMap<string, Located>;
  readonly pathItems: ReadonlyMap<string, ReadonlyMap<string, Located>>;
  readonly referenceContexts: ReadonlyMap<string, ReferenceContext>;
  /** Original inputs before any compatibility rewrites, keyed by document URL. */
  readonly sources: ReadonlyMap<string, unknown>;
  readonly byUrl: ReadonlyMap<string, unknown>;
}

export interface SchemaEntry extends Located {
  readonly version: Version;
}

export interface DocumentOptions extends Pick<ValidatorOptions, 'baseUrl' | 'readDocument'> {
  readonly inheritMaps?: boolean;
  readonly slashlessPointers?: boolean;
}

export interface ReferenceContext {
  readonly version: Version;
  readonly kind: ObjectKind | 'callback';
}

export type Version = '3.0' | '3.1';

function sourceVersion(document: unknown, inherited: Version = '3.1'): Version {
  const version = isRecord(document) ? own(document, 'openapi') : undefined;
  if (typeof version !== 'string') {
    return inherited;
  }

  if (version.startsWith('3.0.')) {
    return '3.0';
  }

  if (version.startsWith('3.1.')) {
    return '3.1';
  }

  return inherited;
}

/** Without `baseUrl`, this URN lets references like `#/components/schemas/Pet` resolve locally. */
export const ROOT_URN = 'urn:openapi-http-validator:root';

export type DocumentErrorCode =
  | 'unsupported_version'
  | 'unsupported_dialect'
  | 'invalid_document'
  | 'invalid_schema'
  | 'schema_compilation_failed'
  | 'duplicate_schema_id'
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

  readonly url: string;
  readonly pointer: string;
  readonly previousLocation?: string;

  constructor(
    code: DocumentErrorCode,
    location: string,
    message: string,
    options?: { cause?: unknown; previousLocation?: string },
  ) {
    super(message, options);
    if (options?.previousLocation !== undefined) {
      this.previousLocation = options.previousLocation;
    }
    this.code = code;
    this.location = location;

    const fragment = code === 'invalid_base_url' ? -1 : location.indexOf('#');
    this.url = fragment < 0 ? location : location.slice(0, fragment);
    this.pointer = fragment < 0 ? '' : decodeURIComponent(location.slice(fragment + 1));
  }
}

export interface SourceChecks {
  document(at: Located, isRoot: boolean): void;
  target(at: Located, context: ReferenceContext): void;
  schema(at: Located, version: Version): void;
}

/** Checks references at startup and loads each external document once. */
export async function loadDocuments(
  spec: unknown,
  options: DocumentOptions = {},
  checks?: SourceChecks,
): Promise<Documents> {
  const { baseUrl, slashlessPointers = false } = options;
  const rootUrl = baseUrl === undefined ? ROOT_URN : normalizeBaseUrl(baseUrl);
  checks?.document({ url: rootUrl, pointer: '', value: spec }, true);

  const sources = new Map<string, unknown>([[rootUrl, spec]]);
  const documents = new Map(sources);

  // Expanding a map can create a missing target. Wait until the documents
  // stop changing before reporting unresolved references.
  while (true) {
    const { expansions, pending, referenceContexts, schemaEntries, schemaTargets, pathItems } =
      walkDocuments(documents, rootUrl, options, checks);

    if (expansions.size === 0 && pending.missing.size === 0) {
      if (pending.error !== undefined) {
        throw pending.error;
      }

      return {
        rootUrl,
        pathItems,
        sources,
        byUrl: documents,
        schemaEntries,
        schemaTargets,
        referenceContexts,
        slashlessPointers,
      };
    }

    applyExpansions(documents, expansions);

    /* oxlint-disable-next-line no-await-in-loop -- the next pass needs the documents loaded here */
    await Promise.all(
      [...pending.missing].map(async ([url, from]) => {
        const value = await readDocument(options, url, from);
        checks?.document({ url, pointer: '', value }, false);

        sources.set(url, value);
        documents.set(url, value);
      }),
    );
  }
}

/** Follows a chain of Reference Objects. Returns `at` unchanged if it has no `$ref`. */
export function resolveReference(documents: Documents, at: Located): Located {
  const { byUrl, referenceContexts, rootUrl, slashlessPointers } = documents;

  // Without a loading pass, missing targets throw immediately.
  const context = referenceContexts.get(formatLocation(at));
  const version = context?.version ?? sourceVersion(byUrl.get(rootUrl));

  const references = { documents: byUrl, slashlessPointers };
  const overrides: ReferenceOverrides = {};
  const resolved = resolveReferenceChain(references, at, { version, overrides });
  const target = resolved?.target ?? at;
  if (!isRecord(target.value)) {
    return target;
  }

  const value = applyOverrides(target.value, overrides, context);
  return value === target.value ? target : { ...target, value };
}

// An OpenAPI 3.1 Reference Object's summary and description replace the
// target's, but only where the target's type has that field.
function applyOverrides(
  value: Readonly<Record<string, unknown>>,
  overrides: ReferenceOverrides,
  context: ReferenceContext | undefined,
): Readonly<Record<string, unknown>> {
  const { description, summary } = overrides;
  let result = value;
  const supportsDescription =
    context === undefined ? Object.hasOwn(value, 'description') : context.kind !== 'callback';
  if (description !== undefined && supportsDescription) {
    result = { ...result, description };
  }

  const supportsSummary =
    context === undefined ? Object.hasOwn(value, 'summary') : context.kind === 'pathItem';
  if (summary !== undefined && supportsSummary) {
    result = { ...result, summary };
  }

  return result;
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
  readonly checks?: SourceChecks | undefined;
  readonly slashlessPointers: boolean;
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
  readonly inheritMaps: boolean;
  readonly pathItems: Map<string, ReadonlyMap<string, Located>>;
  readonly referenceContexts: Map<string, ReferenceContext>;
  readonly pending: PendingReferences;
  readonly schemaEntries: SchemaEntry[];
  /** A later schema may declare the `$id` that a reference uses. */
  readonly schemaReferences: SchemaReference[];
  readonly embeddedSchemas: Map<string, Located>;
  readonly anchors: Map<string, Located>;
  readonly schemaTargets: Map<string, Located>;
  readonly visited: Set<string>;
  readonly pendingSchemas: Map<string, SchemaReference[]>;
  readonly expansions: Map<string, Expansion>;
}

function walkDocuments(
  documents: ReadonlyMap<string, unknown>,
  rootUrl: string,
  options: DocumentOptions,
  checks: SourceChecks | undefined,
): Walk {
  const { inheritMaps = false, slashlessPointers = false } = options;
  const walk: Walk = {
    checks,
    documents,
    pathItems: new Map(),
    referenceContexts: new Map(),
    inheritMaps,
    slashlessPointers,
    pending: { missing: new Map() },
    schemaEntries: [],
    schemaReferences: [],
    embeddedSchemas: new Map(),
    anchors: new Map(),
    schemaTargets: new Map(),
    visited: new Set(),
    pendingSchemas: new Map(),
    expansions: new Map(),
  };

  const value = documents.get(rootUrl);
  walkShape(walk, { url: rootUrl, pointer: '', value }, 'document', sourceVersion(value));

  // Resolving a reference can add more references to this same queue.
  for (const reference of walk.schemaReferences) {
    walkSchemaReference(walk, reference);
  }

  const { missing } = walk.pending;
  for (const [url, references] of walk.pendingSchemas) {
    const [first] = references;
    if (first !== undefined && !missing.has(url)) {
      missing.set(url, first.from);
    }
  }

  return walk;
}

function walkShape(walk: Walk, at: Located, shape: Shape, version: Version): void {
  if (shape === 'schema') {
    const base = version === '3.0' ? at.url : resolveSchemaBase(walk.documents.get(at.url), at);
    walkSchemaEntry(walk, at, { version, base });
    return;
  }

  if (shape === 'pathItem') {
    walkPathItem(walk, at, version);
    return;
  }

  const resolved = resolveShape(walk, at, shape, version);
  if (resolved === undefined) {
    return;
  }

  const { target, version: targetVersion } = resolved;
  if (typeof shape === 'string' && !markVisited(walk, shape, target, targetVersion)) {
    return;
  }

  for (const [field, fieldShape] of childFields(target, shape)) {
    walkShape(walk, field, fieldShape, targetVersion);
  }
}

type OpenApiShape = Exclude<Shape, 'schema'>;

interface ResolvedShape {
  readonly target: Located;
  readonly version: Version;
}

function resolveShape(
  walk: Walk,
  at: Located,
  shape: OpenApiShape,
  version: Version,
): ResolvedShape | undefined {
  if (typeof shape !== 'string' && 'map' in shape) {
    if (shape.referenceObject) {
      return resolveObject(walk, at, { version, kind: 'callback' });
    }

    if (walk.inheritMaps) {
      const target = expandMap(walk, at, shape);
      return target === undefined ? undefined : { target, version };
    }
  }

  if (typeof shape === 'string' && referenceable.has(shape)) {
    return resolveObject(walk, at, { version, kind: shape });
  }

  if (isReference(at.value)) {
    throw misplacedReferenceError(at);
  }

  return { target: at, version };
}

function resolveObject(
  walk: Walk,
  at: Located,
  context: ReferenceContext,
): ResolvedShape | undefined {
  if (isReference(at.value)) {
    walk.referenceContexts.set(formatLocation(at), context);
  }

  return resolveReferenceChain(walk, at, context);
}

function* childFields(at: Located, shape: OpenApiShape): Generator<[Located, Shape]> {
  const { value } = at;
  if (typeof shape !== 'string' && 'list' in shape) {
    if (!isList(value)) {
      return;
    }

    for (const index of value.keys()) {
      yield [child(at, index), shape.list];
    }
    return;
  }

  if (!isRecord(value)) {
    return;
  }

  if (typeof shape === 'string') {
    for (const [key, field] of Object.entries(fields[shape])) {
      if (Object.hasOwn(value, key)) {
        yield [child(at, key), field];
      }
    }
    return;
  }

  for (const key of Object.keys(value)) {
    if (shape.extensions && key.startsWith('x-')) {
      continue;
    }

    yield [child(at, key), shape.map];
  }
}

// EOV lets maps inherit entries through `$ref`. Local entries win.
function expandMap(walk: Walk, at: Located, shape: MapShape): Expansion | undefined {
  if (!isRecord(at.value)) {
    return undefined;
  }

  let current: Expansion = { ...at, value: at.value };
  if (!isReference(current.value)) {
    return current;
  }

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

    if (chain.has(here)) {
      throw cycleError(current);
    }

    chain.set(here, current);

    const target = resolveReferenceTarget(walk, current, current.value.$ref);
    if (target === undefined) {
      return undefined;
    }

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
    if (shape.extensions && key.startsWith('x-')) {
      continue;
    }

    entries.set(key, { $ref: formatLocation(child(inherited, key)) });
  }

  for (const [key, value] of Object.entries(ownEntries)) {
    if (key !== '$ref') {
      entries.set(key, value);
    }
  }

  // Object.fromEntries preserves `__proto__` as an ordinary key.
  return Object.fromEntries(entries);
}

interface SchemaReference {
  readonly version: Version;
  readonly from: Located;
  readonly ref: string;
  readonly url: string;
  readonly fragment: string;
}

function walkSchemaEntry(
  walk: Walk,
  at: Located,
  context: { version: Version; base: string },
): void {
  const { version } = context;
  if (!markVisited(walk, 'entry', at, version)) {
    return;
  }

  walk.checks?.schema(at, version);
  walk.schemaEntries.push({ ...at, version });
  walkSchema(walk, at, context);
}

interface SchemaScope {
  readonly version: Version;
  readonly base: string;
  /** A relative `$id` that `base` can't resolve, such as one without `baseUrl`. */
  readonly unresolvedId?: string | undefined;
}

function walkSchema(walk: Walk, at: Located, context: SchemaScope): void {
  const { version } = context;
  if (!isRecord(at.value) || !markVisited(walk, 'schema', at, version)) {
    return;
  }

  const ref = readReference(at);
  const scope = version === '3.1' ? walkSchemaIdentifiers(walk, at, at.value, context) : context;
  if (ref !== undefined) {
    const target = parseSchemaReference(ref, scope, at);
    walk.schemaReferences.push({ version, from: at, ref, ...target });
    // OpenAPI 3.0 ignores every other field of a Reference Object.
    if (version === '3.0') {
      return;
    }
  }

  for (const schema of childSchemas(at)) {
    walkSchema(walk, schema, scope);
  }
}

// Registers the schema's own `$id`, anchors and `$dynamicRef`, which only 3.1 has.
function walkSchemaIdentifiers(
  walk: Walk,
  at: Located,
  schema: Readonly<Record<string, unknown>>,
  context: SchemaScope,
): SchemaScope {
  const scope = resolveSchemaScope(walk, at, schema, context);
  for (const keyword of ['$anchor', '$dynamicAnchor']) {
    const name = own(schema, keyword);
    if (typeof name === 'string') {
      walk.anchors.set(`${scope.base}#${name}`, at);
    }
  }

  const dynamic = readReference(at, '$dynamicRef');
  if (dynamic !== undefined) {
    const target = parseSchemaReference(dynamic, scope, at);
    walk.schemaReferences.push({ version: scope.version, from: at, ref: dynamic, ...target });
  }

  return scope;
}

function resolveSchemaScope(
  walk: Walk,
  at: Located,
  schema: Readonly<Record<string, unknown>>,
  context: SchemaScope,
): SchemaScope {
  const { version, base, unresolvedId } = context;
  const id = own(schema, '$id');
  if (typeof id !== 'string') {
    return { version, base, unresolvedId };
  }

  const url = resolveUrl(id, base);
  if (url === undefined) {
    return { version, base, unresolvedId: id };
  }

  registerSchema(walk, url, at);
  return { version, base: url, unresolvedId: undefined };
}

// The compiler resolves a relative reference against the schema's `$id`.
// When that `$id` can't be resolved here, neither can the reference.
function parseSchemaReference(
  ref: string,
  scope: SchemaScope,
  from: Located,
): { readonly url: string; readonly fragment: string } {
  const { base, unresolvedId } = scope;
  if (unresolvedId === undefined || parseUrl(ref) !== undefined) {
    return parseReference(ref, base, from);
  }

  const here = formatLocation(from);
  const problem = `${here}: the $ref '${ref}' is relative to the $id '${unresolvedId}'`;
  if (base === ROOT_URN) {
    throw new DocumentError('missing_base_url', here, `${problem}, which needs the baseUrl option`);
  }

  throw new DocumentError(
    'invalid_reference',
    here,
    `${problem}, which doesn't resolve against ${base}`,
  );
}

function registerSchema(walk: Walk, url: string, at: Located): void {
  const previous = walk.embeddedSchemas.get(url);
  if (previous !== undefined) {
    const previousLocation = formatLocation(previous);
    const here = formatLocation(at);
    if (previousLocation !== here) {
      throw new DocumentError(
        'duplicate_schema_id',
        here,
        `${here} and ${previousLocation} both declare ${url}`,
        { previousLocation },
      );
    }

    return;
  }

  walk.embeddedSchemas.set(url, at);
  const pending = walk.pendingSchemas.get(url);
  if (pending === undefined) {
    return;
  }

  for (const reference of pending) {
    walk.schemaReferences.push(reference);
  }
  walk.pendingSchemas.delete(url);
}

export function* childSchemas(at: Located): Generator<Located> {
  const { value } = at;
  if (!isRecord(value)) {
    return;
  }

  for (const keyword of subschemas) {
    if (!Object.hasOwn(value, keyword)) {
      continue;
    }

    const schema = child(at, keyword);
    if (isList(schema.value)) {
      for (const index of schema.value.keys()) {
        yield child(schema, index);
      }
    } else {
      yield schema;
    }
  }

  for (const keyword of subschemaMaps) {
    if (!Object.hasOwn(value, keyword)) {
      continue;
    }

    const map = child(at, keyword);
    if (!isRecord(map.value)) {
      continue;
    }

    for (const key of Object.keys(map.value)) {
      yield child(map, key);
    }
  }
}

function walkSchemaReference(walk: Walk, reference: SchemaReference): void {
  const { url, fragment, from, ref } = reference;
  if (reference.version === '3.0' && !isPointer(fragment)) {
    throw unresolvedError(from, ref);
  }

  // For files like standalone parameter maps, we may only recognize an
  // anchor when we visit the parameter that contains it.
  const anchor = walk.anchors.get(`${url}#${fragment}`);
  if (anchor) {
    walk.schemaTargets.set(formatLocation(from), anchor);
    return;
  }

  const embedded = reference.version === '3.1' ? walk.embeddedSchemas.get(url) : undefined;
  if (embedded === undefined && !walk.documents.has(url)) {
    // A later local reference may reveal an embedded schema with this URL.
    const pending = walk.pendingSchemas.get(url);
    if (pending === undefined) {
      walk.pendingSchemas.set(url, [reference]);
    } else {
      pending.push(reference);
    }
    return;
  }

  const resource = embedded ?? { url, pointer: '', value: walk.documents.get(url) };
  let target: Located | undefined;

  if (isPointer(fragment)) {
    target = resolvePointer(resource, fragment);
  } else if (embedded === undefined) {
    // Embedded resources have already been walked and their anchors indexed.
    target = resolveAnchor(resource, fragment);
  }

  if (target === undefined || target.value === undefined) {
    const { pending } = walk;
    pending.error ??= unresolvedError(from, ref);
    return;
  }

  walk.schemaTargets.set(formatLocation(from), target);
  const document = walk.documents.get(target.url);
  const version = sourceVersion(document, reference.version);
  const base = version === '3.0' ? target.url : resolveSchemaBase(document, target);
  walkSchemaEntry(walk, target, { version, base });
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
  const { url, pointer } = at;
  let base = url;
  let value = document;

  for (const token of parsePointer(pointer)) {
    const id = isRecord(value) ? own(value, '$id') : undefined;
    if (typeof id === 'string') {
      base = resolveUrl(id, base) ?? base;
    }
    value = isRecord(value) || isList(value) ? own(value, token) : undefined;
  }

  return base;
}

// A file can contain a schema or a whole OpenAPI document. In either case,
// only search schemas so an example cannot define an anchor.
function resolveAnchor(resource: Located, name: string): Located | undefined {
  const direct = findSchemaAnchor(resource, name);
  if (direct !== undefined || resource.pointer !== '') {
    return direct;
  }

  for (const schema of documentSchemas(resource, 'document')) {
    if (hasSchemaId(schema)) {
      continue;
    }

    const target = findSchemaAnchor(schema, name);
    if (target !== undefined) {
      return target;
    }
  }

  return undefined;
}

export function* documentSchemas(at: Located, shape: Shape): Generator<Located> {
  if (shape === 'schema') {
    yield at;
    return;
  }

  if (isReference(at.value)) {
    return;
  }

  for (const [field, fieldShape] of childFields(at, shape)) {
    yield* documentSchemas(field, fieldShape);
  }
}

function hasSchemaId(at: Located): boolean {
  return isRecord(at.value) && typeof own(at.value, '$id') === 'string';
}

function findSchemaAnchor(at: Located, name: string): Located | undefined {
  const { value } = at;
  if (!isRecord(value)) {
    return undefined;
  }

  if (own(value, '$anchor') === name || own(value, '$dynamicAnchor') === name) {
    return at;
  }

  for (const schema of childSchemas(at)) {
    if (hasSchemaId(schema)) {
      continue;
    }

    const found = findSchemaAnchor(schema, name);

    if (found !== undefined) {
      return found;
    }
  }

  return undefined;
}

interface ReferenceOverrides {
  description?: string;
  summary?: string;
}

function resolveReferenceChain(
  references: References,
  at: Located,
  options: {
    version: Version;
    kind?: ObjectKind | 'callback';
    overrides?: ReferenceOverrides;
    parts?: ResolvedShape[];
  },
): ResolvedShape | undefined {
  const seen = new Set<string>();
  let current: Located | undefined = at;
  const { kind, overrides, parts } = options;
  let { version } = options;

  while (current !== undefined) {
    version = sourceVersion(references.documents.get(current.url), version);

    if (current !== at && kind !== undefined) {
      references.checks?.target(current, { version, kind });
    }

    parts?.push({ target: current, version });
    const ref = readReference(current);
    if (ref === undefined) {
      return { target: current, version };
    }

    // The first Reference Object in the chain wins.
    if (version === '3.1' && overrides !== undefined && isRecord(current.value)) {
      for (const key of ['description', 'summary'] as const) {
        const value = own(current.value, key);
        if (typeof value === 'string') {
          overrides[key] ??= value;
        }
      }
    }

    const here = formatLocation(current);
    if (seen.has(here)) {
      throw cycleError(current);
    }

    seen.add(here);
    current = resolveReferenceTarget(references, current, ref);
  }
  return undefined;
}

function readReference(at: Located, keyword = '$ref'): string | undefined {
  const { value } = at;
  if (!isRecord(value) || !Object.hasOwn(value, keyword)) {
    return undefined;
  }

  const ref = value[keyword];
  if (typeof ref === 'string') {
    return ref;
  }

  const here = formatLocation(at);
  throw new DocumentError('invalid_reference', here, `${here}: ${keyword} must be a string`);
}

function resolveReferenceTarget(
  references: References,
  from: Located,
  ref: string,
): Located | undefined {
  const { documents, pending, slashlessPointers } = references;
  const { url, fragment } = parseReference(ref, from.url, from);
  if (!isPointer(fragment) && !slashlessPointers) {
    throw new DocumentError(
      'invalid_reference',
      formatLocation(from),
      `Expected a JSON Pointer in '${ref}'`,
    );
  }

  if (!documents.has(url)) {
    if (pending === undefined) {
      throw unresolvedError(from, ref);
    }

    if (!pending.missing.has(url)) {
      pending.missing.set(url, from);
    }
    return undefined;
  }

  // EOV accepts `#components/parameters/id` without the leading slash.
  const pointer = isPointer(fragment) ? fragment : `/${fragment}`;
  const value = evaluatePointer(documents.get(url), pointer);

  if (value !== undefined) {
    return { url, pointer, value };
  }

  if (pending === undefined) {
    throw unresolvedError(from, ref);
  }

  pending.error ??= unresolvedError(from, ref);

  return undefined;
}

function walkPathItem(walk: Walk, at: Located, version: Version): void {
  if (!markVisited(walk, 'pathItem', at, version)) {
    return;
  }

  const location = formatLocation(at);
  const context = { kind: 'pathItem', version } as const;
  if (isReference(at.value)) {
    walk.referenceContexts.set(location, context);
  }

  const parts: ResolvedShape[] = [];
  const resolved = resolveReferenceChain(walk, at, { ...context, parts });
  if (resolved === undefined) {
    return;
  }

  // Each field keeps its own base URL for relative references.
  const declarations = new Map<string, Located>();
  for (const { target, version: targetVersion } of parts) {
    for (const [name, shape] of Object.entries(fields.pathItem)) {
      const field = child(target, name);
      if (field.value === undefined) {
        continue;
      }

      addPathField(declarations, name, field);
      walkShape(walk, field, shape, targetVersion);
    }

    const servers = child(target, 'servers');
    if (servers.value !== undefined) {
      addPathField(declarations, 'servers', servers);
    }
  }
  walk.pathItems.set(location, declarations);
}

function addPathField(declarations: Map<string, Located>, name: string, field: Located): void {
  const previous = declarations.get(name);
  if (previous !== undefined) {
    throw new DocumentError(
      'reference_siblings',
      formatLocation(previous),
      `Conflicting Path Item field ${name}`,
      { previousLocation: formatLocation(field) },
    );
  }

  declarations.set(name, field);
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
  if (token === undefined) {
    return replacement;
  }

  if (isList(value)) {
    const copy = [...value];
    copy[Number(token)] = replaceAt(copy[Number(token)], rest, replacement);
    return copy;
  }

  if (!isRecord(value)) {
    return value;
  }

  // A computed key keeps `__proto__` from changing the object's prototype.
  return { ...value, [token]: replaceAt(own(value, token), rest, replacement) };
}

function markVisited(walk: Walk, kind: string, at: Located, version: Version): boolean {
  const key = `${version} ${kind} ${formatLocation(at)}`;

  if (walk.visited.has(key)) {
    return false;
  }

  walk.visited.add(key);

  return true;
}

export function child(at: Located, key: string | number): Located {
  const { url, pointer, value: parent } = at;
  const value = isRecord(parent) || isList(parent) ? own(parent, String(key)) : undefined;
  return { url, pointer: appendPointer(pointer, key), value };
}

export function formatLocation({ url, pointer }: Pick<Located, 'url' | 'pointer'>): string {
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
  if (url === undefined) {
    return undefined;
  }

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

export function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isReference(value: unknown): value is { readonly $ref: string } {
  return isRecord(value) && typeof own(value, '$ref') === 'string';
}

function own(value: object, key: string): unknown {
  return Object.hasOwn(value, key) ? (Reflect.get(value, key) as unknown) : undefined;
}
