import { walkDocuments } from './discovery.ts';
import { DocumentError } from './errors.ts';
import { formatLocation, type Located } from './location.ts';
import { applyExpansions } from './map-inheritance.ts';
import type { DocumentOptions, Documents, SourceChecks } from './types.ts';
import { normalizeBaseUrl, ROOT_URN } from './uris.ts';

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
