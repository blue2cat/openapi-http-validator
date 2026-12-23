import { DocumentError } from './documents/errors.ts';
import { child, formatLocation, isList, isRecord, type Located } from './documents/location.ts';
import { resolveReference } from './documents/references.ts';
import type { SchemaIndex, Source } from './documents/source.ts';
import type { Documents, SchemaEntry } from './documents/types.ts';
import { normalizeParameter, type ParameterFields } from './parameters/declaration.ts';
import type { Operation } from './types.ts';

type Definition = Readonly<Record<string, unknown>>;
export type Content = ReadonlyMap<string, MediaType>;

interface MediaType {
  readonly definition: Definition;
  readonly schema: SchemaEntry | undefined;
}

export interface Parameter extends MediaType, ParameterFields {
  readonly content: Content;
}

interface ResponseDeclaration {
  readonly definition: Definition;
  readonly headers: ReadonlyMap<string, Parameter>;
  readonly content: Content;
}

type SecurityAlternatives = readonly (readonly SecurityRequirement[])[];

interface SecurityRequirement {
  readonly name: string;
  readonly scheme: Definition;
  readonly scopes: readonly string[];
  /** Where an `apiKey` scheme sends its credential. */
  readonly apiKey: ApiKey | undefined;
}

interface ApiKey {
  readonly location: string;
  /** Lower-case for headers. */
  readonly name: string;
}

export interface OperationDeclarations {
  readonly operation: Operation;
  readonly servers: readonly Definition[];
  readonly security: SecurityAlternatives;
  readonly parameters: readonly Parameter[];
  readonly requestBody: { readonly required: boolean; readonly content: Content } | undefined;
  readonly responses: ReadonlyMap<string, ResponseDeclaration>;
}

export interface CompiledOperation<T> extends OperationDeclarations {
  readonly prepared: T;
}

export interface Operations<T> {
  readonly rootUrl: string;
  readonly entries: readonly CompiledOperation<T>[];
  resolveOperation(operation: Operation): CompiledOperation<T>;
}

interface Context {
  readonly root: Located;
  readonly documents: Documents;
  readonly schemas: SchemaIndex;
  readonly schemes: Located;
}

export function compileOperations<T>(
  source: Source,
  prepare: (declarations: OperationDeclarations) => T,
): Operations<T> {
  const context = createContext(source);
  const entries: CompiledOperation<T>[] = [];
  const handles = new Map<Operation, CompiledOperation<T>>();

  for (const declarations of collectOperations(context)) {
    const prepared = prepare(declarations);
    const compiled = { ...declarations, prepared };
    entries.push(compiled);
    handles.set(compiled.operation, compiled);
  }

  function resolveOperation(operation: Operation): CompiledOperation<T> {
    const compiled = handles.get(operation);
    if (compiled === undefined) {
      throw new TypeError('Expected an operation from this validator');
    }

    return compiled;
  }

  return { rootUrl: source.rootUrl, entries, resolveOperation };
}

function createContext({ schemas, ...source }: Source): Context {
  const documents = copyDocuments(source);
  const { byUrl, rootUrl } = documents;
  const root = { url: rootUrl, pointer: '', value: byUrl.get(rootUrl) };

  const components = child(root, 'components');
  const schemes = child(components, 'securitySchemes');
  return { documents, root, schemas, schemes };
}

// A document built in code can hold values that can't be copied, such as functions.
function copyDocuments(source: Documents): Documents {
  try {
    return structuredClone(source);
  } catch (cause) {
    throw new DocumentError(
      'invalid_document',
      source.rootUrl,
      'Documents can contain only values that structuredClone copies',
      { cause },
    );
  }
}

function* collectOperations(context: Context): Generator<OperationDeclarations> {
  const { documents, root } = context;
  const servers = resolveServers(child(root, 'servers')) ?? [{ url: '/' }];
  const security = resolveSecurity(context, child(root, 'security')) ?? [];
  const paths = child(root, 'paths');

  for (const path of keys(paths)) {
    if (!path.startsWith('/')) {
      continue;
    }

    const item = child(paths, path);
    const fields = documents.pathItems.get(formatLocation(item));

    if (fields === undefined) {
      throw invalid(item);
    }

    const defaults = {
      path,
      security,
      servers: resolveServers(fields.get('servers')) ?? servers,
      parameters: resolveParameters(context, fields.get('parameters')),
    };

    for (const [method, at] of fields) {
      if (method === 'parameters' || method === 'servers') {
        continue;
      }

      yield resolveOperationDeclarations(context, { method, at }, defaults);
    }
  }
}

interface PathDefaults {
  readonly path: string;
  readonly servers: readonly Definition[];
  readonly parameters: ReadonlyMap<string, Parameter>;
  readonly security: SecurityAlternatives;
}

function resolveOperationDeclarations(
  context: Context,
  { method, at }: { method: string; at: Located },
  defaults: PathDefaults,
): OperationDeclarations {
  const definition = object(at);
  const { operationId } = definition;
  const requestBody = resolveRequestBody(context, child(at, 'requestBody'));
  const overrides = resolveParameters(context, child(at, 'parameters'));
  const parameters = mergeParameters(defaults.parameters, overrides);

  const operation: Operation = {
    path: defaults.path,
    method: method.toUpperCase(),
    operationId: typeof operationId === 'string' ? operationId : undefined,
    requestMediaTypes: requestBody === undefined ? [] : [...requestBody.content.keys()],
    definition,
  };

  freezeMetadata(operation);

  const servers = resolveServers(child(at, 'servers')) ?? defaults.servers;
  const security = resolveSecurity(context, child(at, 'security')) ?? defaults.security;
  const responses = resolveResponses(context, child(at, 'responses'));

  return {
    operation,
    requestBody,
    parameters,
    servers,
    security,
    responses,
  };
}

function freezeMetadata(value: unknown): void {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) {
    return;
  }

  Object.freeze(value);
  for (const nested of Object.values(value)) {
    freezeMetadata(nested);
  }
}

function resolveServers(at: Located | undefined): readonly Definition[] | undefined {
  if (at?.value === undefined) {
    return undefined;
  }

  if (!isList(at.value)) {
    throw invalid(at);
  }

  if (at.value.length === 0) {
    return undefined;
  }

  return at.value.map((_, index) => object(child(at, index)));
}

function resolveSecurity(context: Context, at: Located): SecurityAlternatives | undefined {
  const { value } = at;
  if (value === undefined) {
    return undefined;
  }

  if (!isList(value)) {
    throw invalid(at);
  }

  return value.map((_, index) => resolveRequirement(context, child(at, index)));
}

function resolveRequirement(context: Context, at: Located): SecurityRequirement[] {
  const requirements: SecurityRequirement[] = [];
  const definition = object(at);

  for (const [name, scopes] of Object.entries(definition)) {
    const reference = child(context.schemes, name);
    const { value: scheme } = resolveReference(context.documents, reference);

    if (!isRecord(scheme) || !isScopeList(scopes)) {
      throw invalid(child(at, name));
    }

    freezeMetadata(scopes);
    freezeMetadata(scheme);
    requirements.push({ name, scopes, scheme, apiKey: resolveApiKey(scheme) });
  }

  return requirements;
}

function resolveApiKey({ type, in: location, name }: Definition): ApiKey | undefined {
  if (type !== 'apiKey' || typeof location !== 'string' || typeof name !== 'string') {
    return undefined;
  }

  return { location, name: location === 'header' ? name.toLowerCase() : name };
}

function isScopeList(value: unknown): value is readonly string[] {
  return isList(value) && value.every((scope) => typeof scope === 'string');
}

function mergeParameters(
  inherited: ReadonlyMap<string, Parameter>,
  overrides: ReadonlyMap<string, Parameter>,
): Parameter[] {
  const parameters = new Map(inherited);
  for (const [key, parameter] of overrides) {
    parameters.set(key, parameter);
  }

  return [...parameters.values()];
}

function resolveParameters(context: Context, at: Located | undefined): Map<string, Parameter> {
  const parameters = new Map<string, Parameter>();
  if (at?.value === undefined) {
    return parameters;
  }

  if (!isList(at.value)) {
    throw invalid(at);
  }

  for (const index of at.value.keys()) {
    const declaration = child(at, index);
    const media = resolveParameterMedia(context, declaration);
    const { name, in: location } = media.definition;
    if (typeof name !== 'string' || typeof location !== 'string') {
      throw invalid(declaration);
    }

    const fields = normalizeParameter(media.definition, { name, location });
    const key = JSON.stringify([location, fields.name]);
    if (parameters.has(key)) {
      throw invalid(declaration);
    }

    parameters.set(key, { ...media, ...fields });
  }

  return parameters;
}

function resolveParameterMedia(
  context: Context,
  at: Located,
): MediaType & Pick<Parameter, 'content'> {
  const target = resolveReference(context.documents, at);
  const { definition, schema } = resolveMediaType(context, target);
  const content = resolveContent(context, target);

  return { definition, schema, content };
}

function resolveMediaType(context: Context, at: Located): MediaType {
  const { documents, schemas } = context;
  const schema = child(at, 'schema');
  const position = schemas.entryPosition(schema);
  const entry = position === undefined ? undefined : documents.schemaEntries[position];
  if (schema.value !== undefined && entry === undefined) {
    throw invalid(schema);
  }

  return { definition: object(at), schema: entry };
}

function resolveContent(context: Context, at: Located): Content {
  const content = child(at, 'content');
  const mediaTypes = new Map<string, MediaType>();

  for (const name of keys(content)) {
    const media = resolveMediaType(context, child(content, name));
    mediaTypes.set(name, media);
  }

  return mediaTypes;
}

function resolveRequestBody(context: Context, at: Located): OperationDeclarations['requestBody'] {
  if (at.value === undefined) {
    return undefined;
  }

  const target = resolveReference(context.documents, at);
  const body = object(target);
  const content = resolveContent(context, target);

  return { required: body.required === true, content };
}

function resolveResponses(context: Context, at: Located): OperationDeclarations['responses'] {
  const responses = new Map<string, ResponseDeclaration>();

  for (const status of keys(at)) {
    if (status.startsWith('x-')) {
      continue;
    }

    const declaration = child(at, status);
    const target = resolveReference(context.documents, declaration);
    const headers = resolveHeaders(context, child(target, 'headers'));
    const definition = object(target);
    const content = resolveContent(context, target);

    responses.set(status, { definition, headers, content });
  }

  return responses;
}

function resolveHeaders(context: Context, at: Located): ReadonlyMap<string, Parameter> {
  const headers = new Map<string, Parameter>();

  for (const name of keys(at)) {
    const key = name.toLowerCase();
    // OpenAPI says a response header named Content-Type SHALL be ignored.
    if (key === 'content-type') {
      continue;
    }

    const declaration = child(at, name);
    if (headers.has(key)) {
      throw invalid(declaration);
    }

    const media = resolveParameterMedia(context, declaration);
    const fields = normalizeParameter(media.definition, { name, location: 'header' });
    headers.set(key, { ...media, ...fields });
  }

  return headers;
}

function keys(at: Located): string[] {
  return at.value === undefined ? [] : Object.keys(object(at));
}

function object(at: Located): Definition {
  const { value } = at;
  if (!isRecord(value)) {
    throw invalid(at);
  }

  return value;
}

function invalid(at: Located): DocumentError {
  return new DocumentError('invalid_document', formatLocation(at), 'Invalid operation declaration');
}
