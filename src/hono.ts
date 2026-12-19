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
    const response = await run(
      context.req.raw,
      async (values) => {
        context.set('openapi', values);
        await next();
        return context.res;
      },
      context,
      context.req.bodyCache,
    );
    if (response !== context.res) {
      Object.assign(context, { res: response });
      for (const name of ['content-length', 'etag', 'content-md5', 'digest']) {
        context.res.headers.delete(name);
      }
    }
    return context.res;
  };
}
