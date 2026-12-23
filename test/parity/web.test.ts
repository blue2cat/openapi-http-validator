import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';

import { createMiddleware as createFetch } from '../../src/fetch.ts';
import { createMiddleware as createHono, type Variables } from '../../src/hono.ts';
import type { RequestValues } from '../../src/index.ts';
import { cases } from '../cases/index.ts';
import type { Case } from '../cases/types.ts';
import { pickValidated } from './compare.ts';
import { fixtureUrl, loadDocument, isDocument, toWire } from './helpers.ts';

const portable = cases.filter((testCase) => testCase.web);

describe.each(['fetch', 'hono'] as const)('%s', (adapter) => {
  it.each(portable)('$id', async (testCase) => {
    const { expect: want, respond } = testCase;
    let validated: RequestValues | undefined;
    function handler(values: RequestValues | undefined): Response {
      validated = values;
      const init = { status: respond?.status ?? 200, headers: respond?.headers ?? {} };
      if (respond?.body === undefined) {
        return new Response(null, init);
      }
      return Response.json(respond.body, init);
    }

    const response = await runWebCase(adapter, testCase, handler);
    const error: unknown = response.ok ? undefined : await response.json();

    expect(response.status).toBe(want.status);
    expect(error).toEqual(want.issues ? { issues: want.issues } : undefined);
    const values = want.validated ? pickValidated(validated, want.validated) : validated;
    expect(values).toEqual(want.validated);
  });
});

async function runWebCase(
  adapter: 'fetch' | 'hono',
  testCase: Case,
  handler: (values: RequestValues | undefined) => Response,
): Promise<Response> {
  const url = fixtureUrl(testCase.spec);
  const spec = await loadDocument(url);
  if (!isDocument(spec)) {
    throw new Error(`Invalid document: ${testCase.spec}`);
  }
  const options = { ...testCase.options, documentUrl: url.href, readDocument: loadDocument };
  const wire = toWire(testCase.request);
  const requestUrl = new URL(wire.url, 'https://example.test');
  const request = new Request(requestUrl, {
    method: wire.method,
    headers: wire.headers,
    body: wire.body ?? null,
  });
  if (adapter === 'fetch') {
    const validate = await createFetch(spec, options);
    return validate(request, handler);
  }

  const app = new Hono<{ Variables: Variables }>();
  const validate = await createHono(spec, options);
  app.use(validate);
  app.onError((error) => {
    throw error;
  });
  app.all('*', (context) => handler(context.get('openapi')));
  return app.request(request);
}
