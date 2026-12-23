import Draft04 from 'ajv-draft-04';
import addFormats from 'ajv-formats';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';

import { appendPointer, evaluatePointer } from '../json-pointer.ts';
import { errorProperty } from '../schema/issues.ts';
import { normalizeSchema } from '../schema/normalize.ts';
import document30 from '../schemas/3.0-schema-2024-10-18.json' with { type: 'json' };
import vocabulary from '../schemas/3.1-meta-2024-11-10.json' with { type: 'json' };
import document31 from '../schemas/3.1-schema-2026-11-05.json' with { type: 'json' };
import { DocumentError } from './errors.ts';
import { loadDocuments } from './load.ts';
import { formatLocation, type Located } from './location.ts';
import { childSchemas, documentSchemas } from './traversal.ts';
import type {
  DocumentOptions,
  Documents,
  ReferenceContext,
  SchemaEntry,
  SourceChecks,
} from './types.ts';
import type { Version } from './version.ts';

const openApi = 'https://spec.openapis.org/oas/3.1/dialect/base';
const draft = 'https://json-schema.org/draft/2020-12/schema';

interface SourceOptions extends DocumentOptions {
  readonly validateSpec?: boolean;
}

export interface Source extends Documents {
  readonly schemas: SchemaIndex;
}

type SchemaLocation = Pick<Located, 'url' | 'pointer'>;

export interface SchemaIndex {
  readonly lookup: (at: SchemaLocation) => Located | undefined;
  readonly resolveTarget: (at: SchemaLocation) => Located | undefined;
  readonly entryPosition: (at: SchemaLocation) => number | undefined;
}

export async function loadSource(
  spec: unknown,
  options: SourceOptions = {},
  load: typeof loadDocuments = loadDocuments,
): Promise<Source> {
  const checks = createChecks(options.validateSpec ?? true);
  const documents = await load(spec, options, checks);
  const schemaEntries = documents.schemaEntries.map(normalizeSchema);
  const schemas = indexSchemas(schemaEntries, documents.schemaTargets);
  return { ...documents, schemaEntries, schemas };
}

function indexSchemas(
  entries: readonly SchemaEntry[],
  targets: Documents['schemaTargets'],
): SchemaIndex {
  const locations = new Map<string, { schema: Located; position?: number }>();

  // A reference can promote a nested schema to an entry point in either discovery order.
  for (const [position, schema] of entries.entries()) {
    locations.set(formatLocation(schema), { schema, position });
  }

  for (const entry of entries) {
    indexChildren(entry);
  }

  function indexChildren(at: Located): void {
    for (const schema of childSchemas(at)) {
      const key = formatLocation(schema);
      if (locations.has(key)) {
        continue;
      }

      locations.set(key, { schema });
      indexChildren(schema);
    }
  }

  function lookup(at: SchemaLocation): Located | undefined {
    return locations.get(formatLocation(at))?.schema;
  }

  function resolveTarget(at: SchemaLocation): Located | undefined {
    const target = targets.get(formatLocation(at));
    return target === undefined ? undefined : lookup(target);
  }

  function entryPosition(at: SchemaLocation): number | undefined {
    return locations.get(formatLocation(at))?.position;
  }

  return { lookup, resolveTarget, entryPosition };
}

type CompiledChecks = ReturnType<typeof compileChecks>;

function createChecks(validateSpec: boolean): SourceChecks {
  const checksByVersion: Partial<Record<Version, CompiledChecks>> = {};
  const dialects = new Map<string, string>();
  const checked = new Set<string>();
  let defaultDialect = openApi;

  function getChecks(version: Version): CompiledChecks {
    checksByVersion[version] ??= compileChecks(version);
    return checksByVersion[version];
  }

  function validateDocument(at: Located, isRoot: boolean): void {
    const declared = evaluatePointer(at.value, '/openapi');
    if (!isRoot && typeof declared !== 'string') {
      return;
    }

    const version = resolveVersion(at, declared);
    if (version === '3.1') {
      const dialect = resolveDialect(at, 'jsonSchemaDialect', openApi);
      dialects.set(at.url, dialect);

      if (isRoot) {
        defaultDialect = dialect;
      }
    }

    // A referenced file can declare its version without being a whole document.
    // Discovery checks the parts that are used, as it does without a version.
    const isFragment = !isRoot && evaluatePointer(at.value, '/info') === undefined;
    if (isFragment) {
      return;
    }

    if (validateSpec) {
      const { document } = getChecks(version);
      validate(at, document, 'invalid_document');
    }

    // Discovery only visits the referenced parts of external documents.
    if (!isRoot && version === '3.1') {
      for (const schema of documentSchemas(at, 'document')) {
        validateSchema(schema, version);
      }
    }
  }

  function validateTarget(at: Located, { version, kind }: ReferenceContext): void {
    if (!validateSpec) {
      return;
    }

    if (!markVisited(at, version, kind)) {
      return;
    }

    const { definition } = getChecks(version);
    const check = definition(at, kind);
    validate(at, check, 'invalid_document');
  }

  function validateSchema(at: Located, version: Version): void {
    if (!markVisited(at, version, 'schema')) {
      return;
    }

    if (version === '3.0') {
      if (validateSpec) {
        const { definition } = getChecks(version);
        const check = definition(at, 'schema');
        validate(at, check, 'invalid_schema');
      }

      checkPatterns30(at);
      return;
    }

    // The 3.1 document schema leaves Schema Objects open so each resource
    // can opt into plain draft 2020-12 instead of the OpenAPI vocabulary.
    const inherited = dialects.get(at.url) ?? defaultDialect;
    const { context } = getChecks(version);
    const baseVocabulary = validateSpec ? context.getSchema(vocabulary.$id) : undefined;
    checkResources(at, inherited, baseVocabulary);

    const draftSchema = context.getSchema(draft);
    validate(at, draftSchema, 'invalid_schema');
  }

  function markVisited(at: Located, version: Version, kind: string): boolean {
    const key = `${version}:${kind}:${formatLocation(at)}`;
    if (checked.has(key)) {
      return false;
    }

    checked.add(key);
    return true;
  }

  return { document: validateDocument, target: validateTarget, schema: validateSchema };
}

function resolveVersion(at: Located, version: unknown): Version {
  if (typeof version !== 'string' || !/^3\.[01]\.\d+(-.+)?$/.test(version)) {
    throw new DocumentError(
      'unsupported_version',
      formatLocation({ ...at, pointer: '/openapi' }),
      'Expected OpenAPI 3.0.x or 3.1.x',
    );
  }

  return version.startsWith('3.0.') ? '3.0' : '3.1';
}

function resolveDialect(at: Located, keyword: string, fallback: string): string {
  const declared = evaluatePointer(at.value, '/' + keyword);
  if (declared === undefined) {
    return fallback;
  }

  // An empty fragment names the same resource, as in `.../2020-12/schema#`.
  const hasEmptyFragment = typeof declared === 'string' && declared.endsWith('#');
  const dialect = hasEmptyFragment ? declared.slice(0, -1) : declared;

  if (dialect === document31.properties.jsonSchemaDialect.default) {
    return openApi;
  }

  if (dialect === openApi || dialect === draft) {
    return dialect;
  }

  const pointer = appendPointer(at.pointer, keyword);
  throw new DocumentError(
    'unsupported_dialect',
    formatLocation({ ...at, pointer }),
    'Unsupported schema dialect',
  );
}

function checkPatterns30(at: Located): void {
  if (evaluatePointer(at.value, '/$ref') !== undefined) {
    return;
  }

  checkPattern(at);

  for (const child of childSchemas(at)) {
    checkPatterns30(child);
  }
}

function checkResources(
  at: Located,
  inherited: string,
  baseVocabulary: ValidateFunction | undefined,
): void {
  const dialect = resolveDialect(at, '$schema', inherited);
  if (dialect === openApi && baseVocabulary !== undefined) {
    validate(at, baseVocabulary, 'invalid_schema');
  }

  checkPattern(at);
  checkPropertyPatterns(at);

  for (const child of childSchemas(at)) {
    checkResources(child, dialect, baseVocabulary);
  }
}

function checkPropertyPatterns(at: Located): void {
  const patterns = evaluatePointer(at.value, '/patternProperties');
  if (typeof patterns !== 'object' || patterns === null) {
    return;
  }

  for (const pattern of Object.keys(patterns)) {
    const pointer = appendPointer(at.pointer + '/patternProperties', pattern);
    compilePattern(at, pointer, pattern);
  }
}

function checkPattern(at: Located): void {
  const pattern = evaluatePointer(at.value, '/pattern');
  if (typeof pattern === 'string') {
    compilePattern(at, at.pointer + '/pattern', pattern);
  }
}

function compilePattern(at: Located, pointer: string, pattern: string): void {
  try {
    RegExp(pattern, 'u');
  } catch (cause) {
    throw new DocumentError(
      'schema_compilation_failed',
      formatLocation({ ...at, pointer }),
      'Invalid schema pattern',
      { cause },
    );
  }
}

/**
 * RFC 3986 requires braces to be percent-encoded, but references to templated
 * paths such as `#/paths/~1pets~1{id}` commonly leave them as they are.
 */
function compileReferenceFormat(): (value: string) => boolean {
  const standard = addFormats.get('uri-reference', 'full');
  if (!(standard instanceof RegExp)) {
    throw new TypeError('Expected a uri-reference pattern');
  }

  return function isReference(value) {
    const start = value.indexOf('#');
    if (start < 0) {
      return standard.test(value);
    }

    const fragment = value.slice(start);
    const encoded = fragment.replace(/[{}]/g, encodeURIComponent);
    return standard.test(value.slice(0, start) + encoded);
  };
}

function compileChecks(version: Version) {
  const options = {
    strict: false,
    ownProperties: true,
    messages: false,
    formats: { 'media-range': true as const },
  };

  const context = version === '3.0' ? new Draft04(options) : new Ajv2020(options);
  addFormats(context);
  context.addFormat('uri-reference', compileReferenceFormat());

  if (version === '3.1') {
    context.addSchema(vocabulary);
  }

  const schema = version === '3.0' ? document30 : document31;
  const document = context.compile(schema);

  function definition(at: Located, kind: string): ValidateFunction | undefined {
    // Path Items have their own $ref field.
    const ref = evaluatePointer(at.value, '/$ref');
    const role = ref === undefined || kind === 'pathItem' ? kind : 'reference';

    if (version === '3.0') {
      const initial = role.charAt(0);
      const name = initial.toUpperCase() + role.slice(1);
      return context.getSchema(document30.id + '#/definitions/' + name);
    }

    const name =
      role === 'callback'
        ? 'callbacks'
        : role.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
    return context.getSchema(document31.$id + '#/$defs/' + name);
  }

  return { context, document, definition };
}

function validate(
  at: Located,
  check: ValidateFunction | undefined,
  code: 'invalid_document' | 'invalid_schema',
): void {
  if (check === undefined) {
    throw new Error('Missing source schema definition');
  }

  if (check(at.value)) {
    return;
  }

  const error = check.errors?.[0];
  let pointer = at.pointer + (error?.instancePath ?? '');
  const property = error === undefined ? undefined : errorProperty(error);
  if (typeof property === 'string') {
    pointer = appendPointer(pointer, property);
  }

  const location = formatLocation({ ...at, pointer });
  throw new DocumentError(code, location, 'Invalid OpenAPI source at ' + location, {
    cause: check.errors,
  });
}
