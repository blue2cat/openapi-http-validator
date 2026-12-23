import { evaluatePointer } from '../json-pointer.ts';
import { cycleError, DocumentError, unresolvedError } from './errors.ts';
import { formatLocation, isRecord, type Located, own } from './location.ts';
import type { ObjectKind } from './shapes.ts';
import type { Documents, ReferenceContext, SourceChecks } from './types.ts';
import { isPointer, parseReference } from './uris.ts';
import { sourceVersion, type Version } from './version.ts';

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

export interface References {
  readonly checks?: SourceChecks | undefined;
  readonly slashlessPointers: boolean;
  readonly documents: ReadonlyMap<string, unknown>;
  readonly pending?: PendingReferences;
}

export interface PendingReferences {
  /** Maps each missing URL to its first reference for error reporting. */
  readonly missing: Map<string, Located>;
  error?: DocumentError;
}

export interface ResolvedShape {
  readonly target: Located;
  readonly version: Version;
}

interface ReferenceOverrides {
  description?: string;
  summary?: string;
}

export function resolveReferenceChain(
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

export function readReference(at: Located, keyword = '$ref'): string | undefined {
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

export function resolveReferenceTarget(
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
