import { defineConfig } from 'oxfmt';

export default defineConfig({
  singleQuote: true,
  sortImports: true,
  ignorePatterns: ['dist', 'coverage', 'pnpm-lock.yaml', 'test/fixtures/eov'],
});
