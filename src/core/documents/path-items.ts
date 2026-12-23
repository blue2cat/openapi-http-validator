import { DocumentError } from './errors.ts';
import { child, formatLocation, isReference, type Located } from './location.ts';
import { resolveReferenceChain, type ResolvedShape } from './references.ts';
import { fields, type Shape } from './shapes.ts';
import type { Version } from './version.ts';
import { markVisited, type Walk } from './walk.ts';

type WalkField = (field: Located, shape: Shape, version: Version) => void;

/** Merges a Path Item's reference chain, walking each field as it is found. */
export function walkPathItem(
  walk: Walk,
  at: Located,
  version: Version,
  walkField: WalkField,
): void {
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
      walkField(field, shape, targetVersion);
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
