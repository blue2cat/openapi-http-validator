import { readFile } from 'node:fs/promises';
import { sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { parseDocument } from 'yaml';

import { DocumentError } from '../../core/documents/errors.ts';

export interface FileSource {
  readonly spec: unknown;
  readonly documentUrl: string;
  readonly readDocument: (url: string) => Promise<unknown>;
}

/** Resolve relative references from the spec file or, for objects, the working directory. */
export async function loadFileSource(apiSpec: unknown): Promise<FileSource> {
  if (typeof apiSpec !== 'string') {
    const documentUrl = pathToFileURL(`.${sep}`).href;
    return { spec: apiSpec, documentUrl, readDocument: readFileDocument };
  }

  const documentUrl = pathToFileURL(apiSpec).href;
  try {
    const spec = await readFileDocument(documentUrl);
    return { spec, documentUrl, readDocument: readFileDocument };
  } catch (cause) {
    throw new DocumentError('read_failed', documentUrl, `Couldn't read ${documentUrl}`, { cause });
  }
}

async function readFileDocument(url: string): Promise<unknown> {
  const fileUrl = new URL(url);
  // A file URL with a host can open a network share on Windows.
  if (fileUrl.protocol !== 'file:' || fileUrl.host !== '') {
    throw new Error(`${url} isn't a local file`);
  }

  const path = fileURLToPath(fileUrl);
  const bytes = await readFile(path);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const text = decoder.decode(bytes);

  if (/\.json$/i.test(path)) {
    return JSON.parse(text) as unknown;
  }

  return parseYaml(text);
}

function parseYaml(text: string): unknown {
  const document = parseDocument(text, { schema: 'core', resolveKnownTags: false });

  // Unknown tags produce warnings and would otherwise change the parsed value.
  const problem = document.errors[0] ?? document.warnings[0];
  if (problem !== undefined) {
    throw problem;
  }

  return document.toJS() as unknown;
}
