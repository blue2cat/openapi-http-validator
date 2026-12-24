import { compileWeb, type WebOptions, type BodyCache } from './adapters/web/exchange.ts';
import type { OpenApiDocument, RequestValues } from './core/types.ts';

export type { WebOptions };
export type Variables = { openapi: RequestValues | undefined };
interface Context {
  req: { raw: Request; path: string; bodyCache: BodyCache };
  res: Response;
  finalized: boolean;
  body(data: null): Response;
  set(key: 'openapi', values: RequestValues | undefined): void;
}
export type HonoMiddleware = (
  context: Context,
  next: () => Promise<void>,
) => Promise<Response | undefined>;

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
    // Reading context.res here would create a response and change how Hono
    // merges the handler's headers. A new response carries the same headers.
    const { headers } = context.body(null);
    // The Response from @hono/node-server shares its headers with the context.
    const baseHeaders = new Headers(headers);
    const response = await run(
      raw,
      async (values) => {
        // A validator that skips this request must keep another validator's values.
        if (values) {
          context.set('openapi', values);
        }

        await next();
        // Hono reports a handler that returned nothing. Reading context.res
        // would create an empty 200 response and hide that error.
        downstream = context.finalized ? context.res : undefined;
        return downstream;
      },
      { context, path, cache: bodyCache, baseHeaders },
    );
    if (response === downstream) {
      return response;
    }

    // Hono merges the previous response's headers unless it is cleared first.
    Object.assign(context, { res: undefined });
    Object.assign(context, { res: response });
    return response;
  };
}

// Hono routes on a decoded path that keeps %25 and escaped delimiters, so
// /%761 reaches /v1. Validate that path, encoding only what the core rejects.
const unencoded = /[^\x21-\x7E]|[#?\\]/gu;

function encodePath(path: string): string {
  return path.replace(unencoded, (character) => encodeURIComponent(character));
}
