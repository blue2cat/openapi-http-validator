import Draft04 from 'ajv-draft-04';
import addFormats from 'ajv-formats';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';

import {
  childSchemas,
  documentSchemas,
  DocumentError,
  type DocumentOptions,
  type Documents,
  formatLocation,
  loadDocuments,
  type Located,
  type SourceChecks,
  type Version,
} from './documents.ts';
import { appendPointer, evaluatePointer } from './json-pointer.ts';
import document30 from './schemas/3.0-schema-2024-10-18.json' with { type: 'json' };
import vocabulary from './schemas/3.1-meta-2024-11-10.json' with { type: 'json' };
import document31 from './schemas/3.1-schema-2026-11-05.json' with { type: 'json' };

const openApi = 'https://spec.openapis.org/oas/3.1/dialect/base';
const draft = 'https://json-schema.org/draft/2020-12/schema';

interface SourceOptions extends DocumentOptions {
  readonly validateSpec?: boolean;
}

export function loadSource(spec: unknown, options: SourceOptions = {}): Promise<Documents> {
  const checks = createChecks(options.validateSpec ?? true);
  return loadDocuments(spec, options, checks);
}

function createChecks(validateSpec: boolean): SourceChecks {
  const contexts = new Map<Version, ReturnType<typeof compileChecks>>();
  const dialects = new Map<string, string>();
  const checked = new Set<string>();
  let defaultDialect = openApi;

  function checks(version: Version): ReturnType<typeof compileChecks> {
    let context = contexts.get(version);
    if (context === undefined) {
      context = compileChecks(version);
      contexts.set(version, context);
    }
    return context;
  }

  function validateSchema(at: Located, version: Version): void {
    const key = version + 'schema' + formatLocation(at);
    if (checked.has(key)) {
      return;
    }
    checked.add(key);

    if (version === '3.0') {
      const ref = evaluatePointer(at.value, '/$ref');
      if (validateSpec) {
        const role = ref === undefined ? 'schema' : 'reference';
        validate(at, checks(version).definition(role), 'invalid_schema');
      }
      checkPatterns30(at);
      return;
    }

    const inherited = dialects.get(at.url) ?? defaultDialect;
    const { context } = checks(version);
    // The document schema leaves Schema Objects open. Unlike schema-base,
    // this also permits resources that opt into plain draft 2020-12.
    const baseVocabulary = validateSpec ? context.getSchema(vocabulary.$id) : undefined;
    checkResources(at, inherited, baseVocabulary);
    validate(at, context.getSchema(draft), 'invalid_schema');
  }

  return {
    document(at, root) {
      const declared = evaluatePointer(at.value, '/openapi');
      if (!root && typeof declared !== 'string') {
        return;
      }
      const version = resolveVersion(at, declared);
      if (version === '3.1') {
        const dialect = resolveDialect(at, 'jsonSchemaDialect', openApi);
        dialects.set(at.url, dialect);
        if (root) {
          defaultDialect = dialect;
        }
      }
      if (validateSpec) {
        validate(at, checks(version).document, 'invalid_document');
      }
      if (version === '3.1' && !root) {
        // Discovery only visits the referenced parts of external documents.
        for (const schema of documentSchemas(at, 'document')) {
          validateSchema(schema, version);
        }
      }
    },
    target(at, { version, kind }) {
      const key = version + kind + formatLocation(at);
      if (!validateSpec || checked.has(key)) {
        return;
      }
      checked.add(key);
      const ref = evaluatePointer(at.value, '/$ref');
      const role = ref === undefined || kind === 'pathItem' ? kind : 'reference';
      validate(at, checks(version).definition(role), 'invalid_document');
    },
    schema: validateSchema,
  };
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
  const dialect = evaluatePointer(at.value, '/' + keyword);
  if (dialect === undefined) {
    return fallback;
  }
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
  const patterns = evaluatePointer(at.value, '/patternProperties');
  if (typeof patterns === 'object' && patterns !== null) {
    for (const pattern of Object.keys(patterns)) {
      const pointer = appendPointer(at.pointer + '/patternProperties', pattern);
      compilePattern(at, pointer, pattern);
    }
  }
  for (const child of childSchemas(at)) {
    checkResources(child, dialect, baseVocabulary);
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

function compileChecks(version: Version) {
  const options = {
    strict: false,
    ownProperties: true,
    messages: false,
    formats: { 'media-range': true as const },
  };
  const context = version === '3.0' ? new Draft04(options) : new Ajv2020(options);
  addFormats(context);
  if (version === '3.1') {
    context.addSchema(vocabulary);
  }
  const schema = version === '3.0' ? document30 : document31;
  const document = context.compile(schema);

  function definition(role: string): ValidateFunction | undefined {
    if (version === '3.0') {
      const name = role.charAt(0).toUpperCase() + role.slice(1);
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
  const property: unknown =
    error?.params.missingProperty ??
    error?.params.additionalProperty ??
    error?.params.unevaluatedProperty;
  if (typeof property === 'string') {
    pointer = appendPointer(pointer, property);
  }
  const location = formatLocation({ ...at, pointer });
  throw new DocumentError(code, location, 'Invalid OpenAPI source at ' + location, {
    cause: check.errors,
  });
}
