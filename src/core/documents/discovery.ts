import { misplacedReferenceError } from './errors.ts';
import { formatLocation, isReference, type Located } from './location.ts';
import { expandMap } from './map-inheritance.ts';
import { walkPathItem } from './path-items.ts';
import { resolveReferenceChain, type ResolvedShape } from './references.ts';
import { resolveSchemaBase, walkSchemaEntry, walkSchemaReference } from './schema-resources.ts';
import { referenceable, type Shape } from './shapes.ts';
import { childFields, type OpenApiShape } from './traversal.ts';
import type { DocumentOptions, ReferenceContext, SourceChecks } from './types.ts';
import { sourceVersion, type Version } from './version.ts';
import { markVisited, type Walk } from './walk.ts';

export function walkDocuments(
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
    walkPathItem(walk, at, version, (field, fieldShape, fieldVersion) => {
      walkShape(walk, field, fieldShape, fieldVersion);
    });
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
