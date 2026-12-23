import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { cwd } from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { loadExpressDocuments } from '../src/adapters/express/documents.ts';
import { loadFileSource } from '../src/adapters/express/files.ts';
import { loadDocuments } from '../src/core/documents/load.ts';
import { cases } from './cases/index.ts';
import { fixtureUrl } from './parity/helpers.ts';

async function writeFiles(files: Readonly<Record<string, string | Uint8Array>>): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'openapi-http-validator-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const entries = Object.entries(files);
  const writes = entries.map(async ([name, contents]) => {
    const path = join(directory, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, contents);
  });
  await Promise.all(writes);

  return directory;
}

function referenceFromWorkingDirectory(path: string): string {
  const relativePath = relative(cwd(), path);
  return relativePath.replaceAll(sep, '/');
}

const info = { title: 'Pets', version: '1' };

describe('loadFileSource', () => {
  it('resolves nested references and decodes file names from a relative spec path', async () => {
    const directory = await writeFiles({
      'api/openapi.yaml': `
openapi: 3.1.0
info: { title: Pets, version: '1' }
paths:
  /pets:
    $ref: paths/pets.yaml#/pets
`,
      'api/paths/pets.yaml': `
pets:
  get:
    responses:
      '200':
        description: A pet
        content:
          application/json:
            schema:
              $ref: ../schemas/pet%20schema.json
`,
      'api/schemas/pet schema.json': '{ "type": "object", "required": ["name"] }',
    });
    const rootPath = join(directory, 'api/openapi.yaml');
    const pathsFile = join(directory, 'api/paths/pets.yaml');
    const petFile = join(directory, 'api/schemas/pet schema.json');
    const petUrl = pathToFileURL(petFile).href;
    const relativePath = relative(cwd(), rootPath);

    const source = await loadFileSource(relativePath);
    const readDocument = vi.fn<typeof source.readDocument>(source.readDocument);
    const documents = await loadDocuments(source.spec, { ...source, readDocument });

    expect(source.documentUrl).toBe(pathToFileURL(rootPath).href);
    expect(readDocument.mock.calls).toEqual([[pathToFileURL(pathsFile).href], [petUrl]]);
    const pet = documents.schemaEntries.find((entry) => entry.url === petUrl);
    expect(pet).toMatchObject({ pointer: '', value: { type: 'object', required: ['name'] } });
  });

  it("resolves a spec object's relative references against the working directory", async () => {
    const directory = await writeFiles({ 'pet.yaml': 'type: string\n' });
    const petPath = join(directory, 'pet.yaml');
    const spec = {
      openapi: '3.1.0',
      info,
      components: { schemas: { Pet: { $ref: referenceFromWorkingDirectory(petPath) } } },
    };

    const source = await loadFileSource(spec);
    const documents = await loadDocuments(source.spec, source);

    expect(source.spec).toBe(spec);
    expect(documents.byUrl.get(pathToFileURL(petPath).href)).toEqual({ type: 'string' });
  });

  it.each([
    'https://example.com/pet.yaml',
    'http://localhost/pet.yaml',
    'file://server.invalid/share/pet.yaml',
  ])("doesn't read the remote reference %s", async (url) => {
    const spec = { openapi: '3.1.0', info, components: { schemas: { Pet: { $ref: url } } } };

    const source = await loadFileSource(spec);

    await expect(loadDocuments(source.spec, source)).rejects.toMatchObject({
      code: 'read_failed',
      url,
      cause: { name: 'Error' },
    });
  });

  it('reports a missing spec file with its URL and cause', async () => {
    const directory = await writeFiles({});
    const path = join(directory, 'openapi.yaml');

    await expect(loadFileSource(path)).rejects.toMatchObject({
      name: 'DocumentError',
      code: 'read_failed',
      url: pathToFileURL(path).href,
      cause: { code: 'ENOENT' },
    });
  });

  it.each([
    ['a YAML syntax error', 'openapi.yaml', 'paths: [\n'],
    ['an unknown YAML tag', 'openapi.yaml', 'openapi: !version 3.1.0\n'],
    ['a YAML timestamp tag', 'openapi.yaml', 'example: !!timestamp 2020-01-01'],
    ['a JSON syntax error', 'openapi.json', '{ "openapi": "3.1.0", }'],
    ['text that is not UTF-8', 'openapi.yaml', Uint8Array.of(0x6f, 0x3a, 0x20, 0xe9)],
  ])('rejects a file with %s', async (_, name, contents) => {
    const directory = await writeFiles({ [name]: contents });
    const path = join(directory, name);

    await expect(loadFileSource(path)).rejects.toMatchObject({
      code: 'read_failed',
      url: pathToFileURL(path).href,
      cause: expect.any(Error) as unknown,
    });
  });

  it('keeps YAML 1.2 scalars even with a YAML 1.1 directive', async () => {
    const directory = await writeFiles({ 'pet.yaml': '%YAML 1.1\n---\nexample: yes\n' });
    const path = join(directory, 'pet.yaml');

    const source = await loadFileSource(path);

    expect(source.spec).toEqual({ example: 'yes' });
  });

  it('requires JSON syntax even when the extension is encoded', async () => {
    const directory = await writeFiles({ 'pet.json': 'type: string' });
    const base = pathToFileURL(directory + sep);
    const url = new URL('pet%2Ejson', base).href;
    const source = await loadFileSource({});

    await expect(source.readDocument(url)).rejects.toThrow(SyntaxError);
  });

  it('reads JSON that starts with a byte order mark', async () => {
    const directory = await writeFiles({ 'openapi.json': '\uFEFF{ "openapi": "3.1.0" }' });

    const path = join(directory, 'openapi.json');
    const source = await loadFileSource(path);

    expect(source.spec).toEqual({ openapi: '3.1.0' });
  });
});

describe('parity fixtures', () => {
  const specs = new Set<string>();
  for (const testCase of cases) {
    if (testCase.express?.loadFailure) {
      continue;
    }
    specs.add(testCase.spec);
  }

  it.each([...specs])('loads %s from its path with the Express settings', async (spec) => {
    const path = fileURLToPath(fixtureUrl(spec));

    const source = await loadFileSource(path);
    const documents = await loadExpressDocuments(source.spec, source);

    expect(documents.rootUrl).toBe(fixtureUrl(spec).href);
  });

  it('merges the external maps in the unchanged EOV fixture openapi.yaml', async () => {
    const path = fileURLToPath(fixtureUrl('eov/resources/openapi.yaml'));

    const source = await loadFileSource(path);
    const documents = await loadExpressDocuments(source.spec, source);

    expect(documents.byUrl.get(documents.rootUrl)).toMatchObject({
      components: {
        schemas: { NewPet: { $ref: fixtureUrl('eov/resources/xt.newpet.yaml#/NewPet').href } },
        parameters: {
          id: { $ref: fixtureUrl('eov/resources/xt.openapi.parameters.yaml#/parameters/id').href },
        },
      },
    });
  });
});
