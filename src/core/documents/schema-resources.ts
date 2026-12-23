import { evaluatePointer, parsePointer } from '../json-pointer.ts';
import { DocumentError, unresolvedError } from './errors.ts';
import { formatLocation, isList, isRecord, type Located, own } from './location.ts';
import { readReference } from './references.ts';
import { childSchemas, documentSchemas } from './traversal.ts';
import { isPointer, parseReference, parseUrl, resolveUrl, ROOT_URN } from './uris.ts';
import { sourceVersion, type Version } from './version.ts';
import { markVisited, type SchemaReference, type Walk } from './walk.ts';

export function walkSchemaEntry(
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
  /** A relative `$id` that `base` can't resolve, such as one without `documentUrl`. */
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
    throw new DocumentError(
      'missing_base_url',
      here,
      `${problem}, which needs the documentUrl option`,
    );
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

export function walkSchemaReference(walk: Walk, reference: SchemaReference): void {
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
export function resolveSchemaBase(document: unknown, at: Located): string {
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
