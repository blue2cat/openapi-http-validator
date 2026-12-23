import { test } from 'bun:test';

import { registerTests } from './integration.mjs';

function serve(handler) {
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: handler });
  return { url: server.url, stop: () => server.stop(true) };
}

await registerTests(test, serve);
