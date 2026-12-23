import { walkDocuments } from './discovery.ts';
import { DocumentError } from './errors.ts';
import { child, formatLocation, type Located } from './location.ts';
import { applyExpansions } from './map-inheritance.ts';
import type { DocumentOptions, Documents, SourceChecks } from './types.ts';
import { normalizeBaseUrl, ROOT_URN } from './uris.ts';

/** Checks references at startup and loads each external document once. */
export async function loadDocuments(
  spec: unknown,
  options: DocumentOptions = {},
  checks?: SourceChecks,
): Promise<Documents> {
  const { documentUrl, slashlessPointers = false } = options;
  const rootUrl = documentUrl === undefined ? ROOT_URN : normalizeBaseUrl(documentUrl);
  checkDocument(rootUrl, spec, checks, true);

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
        checkDocument(url, value, checks, false);

        sources.set(url, value);
        documents.set(url, value);
      }),
    );
  }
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

function checkDocument(
  url: string,
  value: unknown,
  checks: SourceChecks | undefined,
  isRoot: boolean,
): void {
  const root = { url, pointer: '', value };
  // A dereferenced JavaScript cycle would recurse before schema validation completes.
  checkCycles(root);
  checks?.document(root, isRoot);
}

function checkCycles(root: Located): void {
  const ancestors = new Set<object>();
  const checked = new Set<object>();
  const stack: { at: Located; value: object; keys: ArrayIterator<string> }[] = [];

  function enter(at: Located): void {
    const { value } = at;
    if (typeof value !== 'object' || value === null) {
      return;
    }

    if (checked.has(value)) {
      return;
    }

    if (ancestors.has(value)) {
      throw new DocumentError(
        'invalid_document',
        formatLocation(at),
        'Use $ref for recursive schemas',
      );
    }

    ancestors.add(value);
    const keys = Object.keys(value);
    stack.push({ at, value, keys: keys.values() });
  }

  enter(root);
  while (true) {
    const frame = stack.at(-1);
    if (!frame) {
      break;
    }

    const key = frame.keys.next();
    if (key.done) {
      ancestors.delete(frame.value);
      checked.add(frame.value);
      stack.pop();
      continue;
    }

    const nested = child(frame.at, key.value);
    enter(nested);
  }
}
