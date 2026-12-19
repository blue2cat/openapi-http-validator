import { type Documents, type DocumentOptions, loadDocuments } from './core/documents.ts';

export function loadExpressDocuments(
  spec: unknown,
  options: Pick<DocumentOptions, 'baseUrl' | 'readDocument'> = {},
): Promise<Documents> {
  return loadDocuments(spec, { ...options, inheritMaps: true, slashlessPointers: true });
}
