import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    express: 'src/express.ts',
    fetch: 'src/fetch.ts',
    hono: 'src/hono.ts',
  },
  format: ['esm', 'cjs'],
  platform: 'neutral',
  // The neutral platform doesn't know Node's builtins. The Node-only
  // modules outside `src/core/` import them from the runtime.
  deps: { neverBundle: [/^node:/] },
  target: 'es2022',
  fixedExtension: true,
  tsconfig: 'tsconfig.lib.json',
  dts: true,
  sourcemap: true,
  clean: true,
});
