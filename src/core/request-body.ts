import { ValidationError, type ValidationIssue } from './errors.ts';
import { compileMedia } from './http/media.ts';
import type { OperationDeclarations } from './operations.ts';
import type { CompileSchema, SchemaCheck } from './schema/compiler.ts';
import type { HeaderValues, ValidateRequestOptions } from './types.ts';

export interface BodyReader extends Pick<ValidateRequestOptions, 'readBody'> {
  /** Resolves false when the stream behind `readBody` is empty. Assumed true when omitted. */
  readonly hasBody?: () => Promise<boolean>;
}

type BodyInput =
  | {
      readonly ok: true;
      /** Returns the transformed body, adding any issues. */
      validate(issues: ValidationIssue[]): unknown;
    }
  | { readonly ok: false; readonly error: ValidationError };

export interface RequestBody {
  /** Checks the media type before reading, so an unsupported body is never read. */
  read(parsed: unknown, contentType: HeaderValues[string], reader: BodyReader): Promise<BodyInput>;
}

// RFC 9110 gives content in these requests no defined meaning, and some clients
// send an empty JSON object with every request.
const methodsWithoutContent: ReadonlySet<string> = new Set(['GET', 'HEAD', 'DELETE']);

const ignoredBody: RequestBody = {
  async read() {
    return { ok: true, validate: () => undefined };
  },
};

export function compileRequestBody(
  { operation, requestBody: declaration }: OperationDeclarations,
  compile: CompileSchema,
): RequestBody {
  if (declaration === undefined && methodsWithoutContent.has(operation.method)) {
    return ignoredBody;
  }

  const matchMedia = compileMedia(declaration?.content, compile);
  const isDeclared = declaration !== undefined;
  const required = declaration?.required === true;

  return {
    async read(parsed, contentType, reader) {
      const media = matchMedia(contentType);
      const readBody = media ? reader.readBody : await resolveUnmatchedReader(reader);
      const hasBody = readBody !== undefined || parsed !== undefined;
      const needsMedia = hasBody || (isDeclared && contentType !== undefined);
      if (needsMedia && !media) {
        return { ok: false, error: unsupportedMediaError() };
      }

      let input = parsed;
      if (readBody && media) {
        try {
          input = await readBody(media.type, media.charset);
        } catch (error) {
          return { ok: false, error: toBodyError(error) };
        }
      }

      const check = { validate: media?.validate, required };
      return { ok: true, validate: (issues) => validateBody(input, check, issues) };
    },
  };
}

// Node servers supply a stream even when the client sent no body. An empty
// stream counts as absent, so it needs no media type.
async function resolveUnmatchedReader({
  readBody,
  hasBody,
}: BodyReader): Promise<BodyReader['readBody']> {
  if (!readBody || !hasBody) {
    return readBody;
  }

  const isPresent = await hasBody();
  return isPresent ? readBody : undefined;
}

function unsupportedMediaError(): ValidationError {
  return new ValidationError(415, [
    {
      in: 'header',
      path: '/content-type',
      code: 'unsupported_media_type',
      message: 'Expected a declared request media type',
    },
  ]);
}

/** Rethrows anything that isn't the client's fault. */
function toBodyError(error: unknown): ValidationError {
  if (error instanceof ValidationError) {
    return error;
  }

  if (error instanceof SyntaxError) {
    return new ValidationError(400, [
      { in: 'body', path: '', code: 'malformed_json', message: 'Invalid JSON' },
    ]);
  }

  throw error;
}

// Defaults, coercion and removeAdditional change the value, so validate a copy.
function validateBody(
  input: unknown,
  { validate, required }: { validate: SchemaCheck | undefined; required: boolean },
  issues: ValidationIssue[],
): unknown {
  if (input === undefined) {
    if (required) {
      issues.push({ in: 'body', path: '', code: 'required', message: 'Missing request body' });
    }

    return undefined;
  }

  const body: unknown = structuredClone(input);
  const result = validate?.(body, { location: 'body', pointer: '' }, issues);
  return result?.ok ? result.value : body;
}
