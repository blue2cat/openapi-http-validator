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
  // Neutral builds don't recognize Node builtins.
  deps: { neverBundle: [/^node:/] },
  target: 'es2022',
  fixedExtension: true,
  tsconfig: 'tsconfig.lib.json',
  dts: true,
  sourcemap: true,
  clean: true,
});
