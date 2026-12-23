import { formatLocation, type Located } from './location.ts';
import type { PendingReferences, References } from './references.ts';
import type { ReferenceContext, SchemaEntry } from './types.ts';
import type { Version } from './version.ts';

export interface Expansion extends Located {
  readonly value: Readonly<Record<string, unknown>>;
}

export interface SchemaReference {
  readonly version: Version;
  readonly from: Located;
  readonly ref: string;
  readonly url: string;
  readonly fragment: string;
}

/** State for one pass over the loaded documents. */
export interface Walk extends References {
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

export function markVisited(walk: Walk, kind: string, at: Located, version: Version): boolean {
  const key = `${version} ${kind} ${formatLocation(at)}`;

  if (walk.visited.has(key)) {
    return false;
  }

  walk.visited.add(key);

  return true;
}
