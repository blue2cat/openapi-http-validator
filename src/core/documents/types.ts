import type { ValidatorOptions } from '../types.ts';
import type { Located } from './location.ts';
import type { ObjectKind } from './shapes.ts';
import type { Version } from './version.ts';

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

export interface DocumentOptions extends Pick<ValidatorOptions, 'documentUrl' | 'readDocument'> {
  readonly inheritMaps?: boolean;
  readonly slashlessPointers?: boolean;
}

export interface ReferenceContext {
  readonly version: Version;
  readonly kind: ObjectKind | 'callback';
}

export interface SourceChecks {
  document(at: Located, isRoot: boolean): void;
  target(at: Located, context: ReferenceContext): void;
  schema(at: Located, version: Version): void;
}
