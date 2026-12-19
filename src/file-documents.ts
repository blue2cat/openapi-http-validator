import { readFile } from 'node:fs/promises';
import { sep } from 'node:path';
import { cwd } from 'node:process';
import { pathToFileURL } from 'node:url';

import { parseDocument } from 'yaml';

import { DocumentError } from './core/documents.ts';

/** A spec with the loader options that read the local files it refers to. */
export interface FileSource {
  readonly spec: unknown;
  readonly baseUrl: string;
  readonly readDocument: (url: string) => Promise<unknown>;
}

/**
 * Reads the spec if `apiSpec` is a file path, which resolves against the
 * working directory. A spec object's relative `$ref`s resolve against the
 * working directory too, as in EOV.
 */
export async function loadFileSource(apiSpec: unknown): Promise<FileSource> {
  if (typeof apiSpec !== 'string') {
    const workingDirectory = pathToFileURL(`${cwd()}${sep}`);
    return { spec: apiSpec, baseUrl: workingDirectory.href, readDocument: readFileDocument };
  }

  const baseUrl = pathToFileURL(apiSpec).href;
  let spec: unknown;
  try {
    spec = await readFileDocument(baseUrl);
  } catch (cause) {
    throw new DocumentError('read_failed', baseUrl, `Couldn't read ${baseUrl}`, { cause });
  }

  return { spec, baseUrl, readDocument: readFileDocument };
}

/**
 * Reads a local JSON or YAML file. Other URL schemes are rejected, so a
 * spec can't make network requests at startup.
 */
export async function readFileDocument(url: string): Promise<unknown> {
  const fileUrl = new URL(url);
  if (fileUrl.protocol !== 'file:') {
    throw new Error(`${url} isn't a local file. Remote references aren't read.`);
  }

  const bytes = await readFile(fileUrl);
  // Fatal decoding rejects a file in another encoding instead of altering
  // its enums and patterns. TextDecoder also drops a byte order mark.
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const text = decoder.decode(bytes);

  const lowerCasePath = fileUrl.pathname.toLowerCase();
  const isJson = lowerCasePath.endsWith('.json');
  return isJson ? (JSON.parse(text) as unknown) : parseYaml(text);
}

function parseYaml(text: string): unknown {
  const document = parseDocument(text);

  // `yaml` only warns about some problems, such as an unknown tag, and then
  // guesses at the value. EOV's parser rejects unknown tags.
  const [problem] = [...document.errors, ...document.warnings];
  if (problem !== undefined) {
    throw problem;
  }

  const value: unknown = document.toJS();
  return value;
}
