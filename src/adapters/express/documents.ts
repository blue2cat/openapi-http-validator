import { loadDocuments } from '../../core/documents/load.ts';
import { isRecord, isReference, type Located } from '../../core/documents/location.ts';
import { fields } from '../../core/documents/shapes.ts';
import type { Documents, DocumentOptions, SourceChecks } from '../../core/documents/types.ts';

export async function loadExpressDocuments(
  spec: unknown,
  options: Pick<DocumentOptions, 'documentUrl' | 'readDocument'> = {},
  checks?: SourceChecks,
): Promise<Documents> {
  const settings = { ...options, inheritMaps: true, slashlessPointers: true };
  if (!checks) {
    return loadDocuments(spec, settings);
  }

  // Check local entries before reading external documents. OpenAPI 3.1 rejects
  // the map's $ref as a component name, so check inherited entries after expansion.
  const documents = await loadDocuments(spec, settings, {
    ...checks,
    document(at, isRoot) {
      const local = localComponents(at);
      checks.document(local, isRoot);
    },
  });

  for (const [url, value] of documents.byUrl) {
    if (value !== documents.sources.get(url)) {
      checks.document({ url, pointer: '', value }, url === documents.rootUrl);
    }
  }
  return documents;
}

function localComponents(at: Located): Located {
  const { value } = at;
  if (!isRecord(value) || !isRecord(value.components)) {
    return at;
  }

  let components: Record<string, unknown> | undefined;
  for (const name of Object.keys(fields.components)) {
    const map = value.components[name];
    if (!isReference(map)) {
      continue;
    }

    const { $ref: _reference, ...local } = map;
    components ??= { ...value.components };
    components[name] = local;
  }
  if (!components) {
    return at;
  }

  return { ...at, value: { ...value, components } };
}
