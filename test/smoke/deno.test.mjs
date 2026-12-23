import { registerTests } from './integration.mjs';

function serve(handler) {
  const hostname = '127.0.0.1';
  const server = Deno.serve({ hostname, port: 0, onListen() {} }, handler);
  return {
    url: `http://${hostname}:${server.addr.port}`,
    stop: () => server.shutdown(),
  };
}

await registerTests(Deno.test, serve);
