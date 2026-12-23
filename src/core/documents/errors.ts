import { formatLocation, type Located } from './location.ts';

export type DocumentErrorCode =
  | 'unsupported_version'
  | 'unsupported_dialect'
  | 'invalid_document'
  | 'invalid_schema'
  | 'schema_compilation_failed'
  | 'duplicate_schema_id'
  | 'invalid_base_url'
  | 'invalid_reference'
  | 'missing_base_url'
  | 'missing_reader'
  | 'read_failed'
  | 'reference_cycle'
  | 'reference_siblings'
  | 'unresolved_reference';

export class DocumentError extends Error {
  override readonly name: string = 'DocumentError';
  readonly code: DocumentErrorCode;

  /** The document URL, with a JSON Pointer fragment if the error is inside the document. */
  readonly location: string;

  readonly url: string;
  readonly pointer: string;
  readonly previousLocation?: string;

  constructor(
    code: DocumentErrorCode,
    location: string,
    message: string,
    options?: { cause?: unknown; previousLocation?: string },
  ) {
    super(message, options);
    if (options?.previousLocation !== undefined) {
      this.previousLocation = options.previousLocation;
    }
    this.code = code;
    this.location = location;

    const fragment = code === 'invalid_base_url' ? -1 : location.indexOf('#');
    this.url = fragment < 0 ? location : location.slice(0, fragment);
    this.pointer = fragment < 0 ? '' : decodeURIComponent(location.slice(fragment + 1));
  }
}

export function cycleError(at: Located): DocumentError {
  const here = formatLocation(at);
  return new DocumentError('reference_cycle', here, `${here}: $ref leads back to itself`);
}

// EOV follows references even here. Silently skipping one could leave
// part of the request unvalidated.
export function misplacedReferenceError(at: Located): DocumentError {
  const here = formatLocation(at);
  return new DocumentError('invalid_reference', here, `${here}: OpenAPI allows no $ref here`);
}

export function unresolvedError(from: Located, ref: string): DocumentError {
  const here = formatLocation(from);
  return new DocumentError('unresolved_reference', here, `${here}: $ref '${ref}' names nothing`);
}
