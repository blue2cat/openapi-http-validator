import addFormats from 'ajv-formats';
import { Ajv2020, type Options, type Schema, type ValidateFunction } from 'ajv/dist/2020.js';

import { type Located, formatLocation } from '../documents/location.ts';
import type { SchemaIndex } from '../documents/source.ts';
import type { Documents } from '../documents/types.ts';
import { encodePointerFragment } from '../json-pointer.ts';
import type { ValidatorOptions } from '../types.ts';
import { compileAccess, registerAccess } from './access.ts';
import { compileAlternatives } from './alternatives.ts';

export type SchemaPolicy = Pick<
  Options,
  'coerceTypes' | 'useDefaults' | 'removeAdditional' | 'allErrors' | 'validateFormats'
> & {
  mode?: 'fast' | 'full';
  formats?: ValidatorOptions['customFormats'];
  access?: { forbidden: 'readOnly' | 'writeOnly'; schemas: SchemaIndex };
};

export function compileContext(documents: Documents, policy: SchemaPolicy = {}): Ajv2020 {
  const { mode = 'fast', formats, access, ...settings } = policy;
  // Validators retain schema values such as const. Keep their copies independent
  // of the caller's document and of the other validation direction.
  const copies = documents.schemaEntries.map((entry) => structuredClone(entry));
  if (access) {
    compileAccess(access.schemas, copies, access.forbidden);
  }

  const { resources, redirects } = collectResources(copies);
  const context = new Ajv2020({
    // Ajv's code optimization pass adds substantial startup time per validator.
    code: { optimize: false },
    strict: false,
    // loadSource has checked each schema. Ajv's own check would need every
    // `$schema` URI registered, including the OpenAPI dialect.
    validateSchema: false,
    validateFormats: false,
    ownProperties: true,
    strictNumbers: true,
    messages: false,
    logger: false,
    ...settings,
  });
  if (policy.validateFormats) {
    registerFormats(context, mode, formats);
  }

  if (access) {
    registerAccess(context, access.forbidden);
  }

  if (settings.useDefaults || settings.coerceTypes || settings.removeAdditional) {
    compileAlternatives(context, copies);
  }

  context.opts.uriResolver = createRedirectResolver(context.opts.uriResolver, redirects);
  for (const [url, resource] of resources) {
    context.addSchema(resource, url);
  }
  return context;
}

interface Resources {
  /** Schemas to register with Ajv, keyed by document URL. */
  readonly resources: Map<string, Schema>;
  /** Where Ajv finds a schema that isn't registered at its own location. */
  readonly redirects: Map<string, string>;
}

// Partial files can have keys like "id" or "type" that Ajv would
// interpret as keywords. Register their schemas under $defs instead.
function collectResources(entries: readonly Located[]): Resources {
  const resources = new Map<string, Schema>();
  const containers = new Map<string, Map<string, Schema>>();
  const redirects = new Map<string, string>();
  const ordered = entries.toSorted((a, b) => a.pointer.length - b.pointer.length);
  for (const entry of ordered) {
    const { url, pointer } = entry;
    if (pointer === '') {
      const schema = readSchema(entry);
      resources.set(url, schema);

      // Ajv indexes anchors below a resource root, but skips the root itself.
      if (typeof schema === 'object' && typeof schema.$anchor === 'string') {
        redirects.set(url + '#' + schema.$anchor, url);
      }
      continue;
    }

    if (resources.has(url)) {
      continue;
    }

    const definitions = containers.get(url) ?? new Map<string, Schema>();
    addEntry(definitions, redirects, entry);
    containers.set(url, definitions);
  }

  for (const [url, definitions] of containers) {
    const schemas = Object.fromEntries(definitions);
    resources.set(url, { $defs: schemas });
  }
  return { resources, redirects };
}

type UriResolver = Ajv2020['opts']['uriResolver'];

function createRedirectResolver(
  uri: UriResolver,
  redirects: ReadonlyMap<string, string>,
): UriResolver {
  return {
    ...uri,
    resolve(base, ref) {
      const resolved = uri.resolve(base, ref);
      const index = resolved.indexOf('#/');
      if (index < 0) {
        return redirects.get(resolved) ?? resolved;
      }

      const pointer = decodeURIComponent(resolved.slice(index + 1));
      const key = resolved.slice(0, index + 1) + encodePointerFragment(pointer);
      return redirects.get(key) ?? resolved;
    },
  };
}

function registerFormats(
  context: Ajv2020,
  mode: 'fast' | 'full',
  formats: ValidatorOptions['customFormats'],
): void {
  addFormats(context, { mode });
  for (const [name, check] of Object.entries(formats ?? {})) {
    if (check instanceof RegExp) {
      const pattern = new RegExp(check);
      context.addFormat(name, (value: string) => {
        pattern.lastIndex = 0;
        return pattern.test(value);
      });
      continue;
    }

    if (typeof check === 'function') {
      context.addFormat(name, compileFormat(check));
    } else if (check.type === 'number') {
      context.addFormat(name, {
        type: 'number',
        validate: compileFormat(check.validate),
      });
    } else {
      context.addFormat(name, compileFormat(check.validate));
    }
  }
}

// JavaScript callbacks can return a truthy non-boolean, including a Promise.
function compileFormat<T>(check: (value: T) => unknown): (value: T) => boolean {
  return (value) => check(value) === true;
}

function readSchema({ url, pointer, value }: Located): Schema {
  if (
    typeof value === 'boolean' ||
    (typeof value === 'object' && value !== null && !Array.isArray(value))
  ) {
    return value;
  }

  throw new Error(`Invalid schema at ${url}#${pointer}`);
}

function addEntry(
  definitions: Map<string, Schema>,
  redirects: Map<string, string>,
  entry: Located,
): void {
  const { url } = entry;
  const source = formatLocation(entry);
  const fragment = source.slice(url.length + 1);

  // A reference may enter a subschema already included by its parent.
  let end = fragment.lastIndexOf('/');
  while (end > 0) {
    const ancestor = redirects.get(url + '#' + fragment.slice(0, end));
    if (ancestor !== undefined) {
      redirects.set(source, ancestor + fragment.slice(end));
      return;
    }

    end = fragment.lastIndexOf('/', end - 1);
  }

  const key = String(redirects.size);
  const schema = readSchema(entry);
  definitions.set(key, schema);
  redirects.set(source, url + '#/$defs/' + key);
}

export function compileValue(context: Ajv2020, ref: string): ValidateFunction {
  // Ajv can replace a property, but cannot return a coerced primitive root.
  return context.compile({
    type: 'object',
    properties: { value: { $ref: ref } },
    required: ['value'],
  });
}
