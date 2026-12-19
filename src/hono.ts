import type { OpenApiDocument, RequestValues } from './core/types.ts';
import { compileWeb, type WebOptions, type BodyCache } from './web.ts';

export type { WebOptions };
export type Variables = { openapi: RequestValues | undefined };
interface Context {
  req: { raw: Request; bodyCache: BodyCache };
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
    const response = await run(
      context.req.raw,
      async (values) => {
        context.set('openapi', values);
        await next();
        downstream = context.res;
        return downstream;
      },
      context,
      context.req.bodyCache,
    );
    if (response === downstream) {
      return response;
    }

    Object.assign(context, { res: response });
    // Hono merges the previous headers into a replacement response.
    for (const name of downstream?.headers.keys() ?? []) {
      if (!response.headers.has(name)) {
        context.res.headers.delete(name);
      }
    }
    return context.res;
  };
}
