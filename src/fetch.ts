import type { OpenApiDocument } from './core/types.ts';
import { compileWeb, type WebOptions, type Handler } from './web.ts';

export type { WebOptions };
export type FetchMiddleware = (request: Request, handler: Handler) => Promise<Response>;

/** Compile a Fetch wrapper. The handler receives validated values or undefined on pass-through. */
export async function createMiddleware(
  spec: OpenApiDocument,
  options: WebOptions = {},
): Promise<FetchMiddleware> {
  const run = await compileWeb(spec, options);
  return (request, handler) => run(request, handler, { context: request });
}
