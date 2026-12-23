import { compileWeb, type WebOptions, type BodyCache } from './adapters/web/exchange.ts';
import type { OpenApiDocument, RequestValues } from './core/types.ts';

export type { WebOptions };
export type Variables = { openapi: RequestValues | undefined };
interface Context {
  req: { raw: Request; path: string; bodyCache: BodyCache };
  res: Response;
  set(key: 'openapi', values: RequestValues | undefined): void;
}
export type HonoMiddleware = (context: Context, next: () => Promise<void>) => Promise<Response>;

/** Expose validated values through c.get('openapi') and preserve cached body reads. */
export async function createMiddleware(
  spec: OpenApiDocument,
  options: WebOptions = {},
): Promise<HonoMiddleware> {
  const run = await compileWeb(spec, options);
  return async (context, next) => {
    let downstream: Response | undefined;
    const { raw, path: routedPath, bodyCache } = context.req;
    const path = encodePath(routedPath);
    const response = await run(
      raw,
      async (values) => {
        context.set('openapi', values);
        await next();
        downstream = context.res;
        return downstream;
      },
      { context, path, cache: bodyCache },
    );
    if (response === downstream) {
      return response;
    }

    Object.assign(context, { res: response });
    // Hono merges downstream headers, which may have changed during the read.
    if (downstream && context.res !== response) {
      restoreHeaders(context.res.headers, downstream, response);
    }

    return context.res;
  };
}

// Put back the validated response's values for headers Hono copied from downstream.
function restoreHeaders(merged: Headers, downstream: Response, response: Response): void {
  for (const name of downstream.headers.keys()) {
    merged.delete(name);
  }

  for (const [name, value] of response.headers) {
    if (downstream.headers.has(name)) {
      merged.append(name, value);
    }
  }
}

// Hono routes on a decoded path that keeps %25 and escaped delimiters, so
// /%761 reaches /v1. Validate that path, encoding only what the core rejects.
const unencoded = /[^\x21-\x7E]|[#?\\]/gu;

function encodePath(path: string): string {
  return path.replace(unencoded, (character) => encodeURIComponent(character));
}
