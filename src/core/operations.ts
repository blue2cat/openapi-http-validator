import {
  child,
  DocumentError,
  type Documents,
  formatLocation,
  isList,
  isRecord,
  type Located,
  resolveReference,
  type SchemaEntry,
} from './documents.ts';
import type { Operation } from './types.ts';

type Definition = Readonly<Record<string, unknown>>;
type Content = ReadonlyMap<string, MediaType>;

interface MediaType {
  readonly definition: Definition;
  readonly schema: SchemaEntry | undefined;
}

interface Parameter extends MediaType {
  readonly content: Content;
}

interface ResponseDeclaration {
  readonly definition: Definition;
  readonly headers: ReadonlyMap<string, Parameter>;
  readonly content: Content;
}

interface SecurityRequirement {
  readonly name: string;
  readonly scheme: Definition;
  readonly scopes: readonly string[];
}

export interface OperationDeclarations {
  readonly operation: Operation;
  readonly servers: readonly Definition[];
  readonly security: readonly (readonly SecurityRequirement[])[];
  readonly parameters: readonly Parameter[];
  readonly requestBody: { readonly required: boolean; readonly content: Content } | undefined;
  readonly responses: ReadonlyMap<string, ResponseDeclaration>;
}

export interface CompiledOperation<T> extends OperationDeclarations {
  readonly prepared: T;
}

export interface Operations<T> {
  readonly entries: readonly CompiledOperation<T>[];
  resolveOperation(operation: Operation): CompiledOperation<T>;
}

interface Context {
  readonly documents: Documents;
  readonly schemas: ReadonlyMap<string, SchemaEntry>;
  readonly schemes: Located;
}

export function compileOperations<T>(
  source: Documents,
  prepare: (declarations: OperationDeclarations) => T,
): Operations<T> {
  const documents = structuredClone(source);
  const root = {
    url: documents.rootUrl,
    pointer: '',
    value: documents.byUrl.get(documents.rootUrl),
  };
  const components = child(root, 'components');
  const schemas = new Map<string, SchemaEntry>();
  for (const schema of documents.schemaEntries) {
    schemas.set(formatLocation(schema), schema);
  }
  const context = { documents, schemas, schemes: child(components, 'securitySchemes') };
  const entries: CompiledOperation<T>[] = [];
  const handles = new Map<Operation, CompiledOperation<T>>();
  for (const declarations of collectOperations(context, root)) {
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

  return { entries, resolveOperation };
}

function* collectOperations(context: Context, root: Located): Generator<OperationDeclarations> {
  const servers = resolveServers(child(root, 'servers')) ?? [{ url: '/' }];
  const security = resolveSecurity(context, child(root, 'security')) ?? [];
  const paths = child(root, 'paths');
  for (const path of keys(paths)) {
    if (!path.startsWith('/')) {
      continue;
    }
    const item = child(paths, path);
    const fields = context.documents.pathItems.get(formatLocation(item));
    if (fields === undefined) {
      throw invalid(item);
    }
    const pathServers = resolveServers(fields.get('servers')) ?? servers;
    const parameters = resolveParameters(context, fields.get('parameters'));
    for (const [method, at] of fields) {
      if (method === 'parameters' || method === 'servers') {
        continue;
      }
      const operation = resolveOperationDeclarations(context, at, {
        path,
        method,
        servers: pathServers,
        parameters,
        security,
      });
      yield operation;
    }
  }
}

interface PathDefaults {
  readonly path: string;
  readonly method: string;
  readonly servers: readonly Definition[];
  readonly parameters: ReadonlyMap<string, Parameter>;
  readonly security: OperationDeclarations['security'];
}

function resolveOperationDeclarations(
  context: Context,
  at: Located,
  defaults: PathDefaults,
): OperationDeclarations {
  const definition = object(at);
  const requestBody = resolveRequestBody(context, child(at, 'requestBody'));
  const parameters = new Map(defaults.parameters);
  const overrides = resolveParameters(context, child(at, 'parameters'));
  for (const [key, parameter] of overrides) {
    parameters.set(key, parameter);
  }
  const operation: Operation = {
    path: defaults.path,
    method: defaults.method.toUpperCase(),
    operationId: typeof definition.operationId === 'string' ? definition.operationId : undefined,
    requestMediaTypes: requestBody === undefined ? [] : [...requestBody.content.keys()],
    definition,
  };
  freezeMetadata(operation);
  return {
    operation,
    requestBody,
    parameters: [...parameters.values()],
    servers: resolveServers(child(at, 'servers')) ?? defaults.servers,
    security: resolveSecurity(context, child(at, 'security')) ?? defaults.security,
    responses: resolveResponses(context, child(at, 'responses')),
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

function resolveSecurity(
  context: Context,
  at: Located,
): OperationDeclarations['security'] | undefined {
  if (at.value === undefined) {
    return undefined;
  }
  if (!isList(at.value)) {
    throw invalid(at);
  }
  return at.value.map((_, index) => resolveRequirement(context, child(at, index)));
}

function resolveRequirement(context: Context, at: Located): SecurityRequirement[] {
  const requirements: SecurityRequirement[] = [];
  for (const [name, scopes] of Object.entries(object(at))) {
    const scheme = resolveReference(context.documents, child(context.schemes, name));
    if (
      !isList(scopes) ||
      !scopes.every((scope) => typeof scope === 'string') ||
      !isRecord(scheme.value)
    ) {
      throw invalid(child(at, name));
    }
    requirements.push({ name, scopes, scheme: scheme.value });
  }
  return requirements;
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
    const parameter = resolveParameter(context, child(at, index));
    const { name, in: location } = parameter.definition;
    if (typeof name !== 'string' || typeof location !== 'string') {
      throw invalid(child(at, index));
    }
    const normalized = location === 'header' ? name.toLowerCase() : name;
    const key = JSON.stringify([location, normalized]);
    if (parameters.has(key)) {
      throw invalid(child(at, index));
    }
    parameters.set(key, parameter);
  }
  return parameters;
}

function resolveParameter(context: Context, at: Located): Parameter {
  const target = resolveReference(context.documents, at);
  return { ...resolveMediaType(context, target), content: resolveContent(context, target) };
}

function resolveMediaType(context: Context, at: Located): MediaType {
  const schema = child(at, 'schema');
  const entry = context.schemas.get(formatLocation(schema));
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
  return { required: body.required === true, content: resolveContent(context, target) };
}

function resolveResponses(context: Context, at: Located): OperationDeclarations['responses'] {
  const responses = new Map<string, ResponseDeclaration>();
  for (const status of keys(at)) {
    if (status.startsWith('x-')) {
      continue;
    }
    const target = resolveReference(context.documents, child(at, status));
    const headers = resolveHeaders(context, child(target, 'headers'));
    responses.set(status, {
      definition: object(target),
      headers,
      content: resolveContent(context, target),
    });
  }
  return responses;
}

function resolveHeaders(context: Context, at: Located): ReadonlyMap<string, Parameter> {
  const headers = new Map<string, Parameter>();
  for (const name of keys(at)) {
    const key = name.toLowerCase();
    if (key === 'content-type') {
      continue;
    }
    if (headers.has(key)) {
      throw invalid(child(at, name));
    }
    const header = resolveParameter(context, child(at, name));
    headers.set(key, header);
  }
  return headers;
}

function keys(at: Located): string[] {
  return at.value === undefined ? [] : Object.keys(object(at));
}

function object(at: Located): Definition {
  if (!isRecord(at.value)) {
    throw invalid(at);
  }
  return at.value;
}

function invalid(at: Located): DocumentError {
  return new DocumentError('invalid_document', formatLocation(at), 'Invalid operation declaration');
}
