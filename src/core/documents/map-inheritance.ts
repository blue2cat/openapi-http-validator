import { parsePointer } from '../json-pointer.ts';
import { cycleError, DocumentError, misplacedReferenceError } from './errors.ts';
import {
  child,
  formatLocation,
  isList,
  isRecord,
  isReference,
  type Located,
  own,
} from './location.ts';
import { resolveReferenceTarget } from './references.ts';
import { type MapShape, referenceable } from './shapes.ts';
import type { Expansion, Walk } from './walk.ts';

// EOV lets maps inherit entries through `$ref`. Local entries win.
export function expandMap(walk: Walk, at: Located, shape: MapShape): Expansion | undefined {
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

export function applyExpansions(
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
