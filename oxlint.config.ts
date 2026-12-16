import { defineConfig } from 'oxlint';

export default defineConfig({
  plugins: ['typescript', 'unicorn', 'oxc', 'import', 'vitest'],
  categories: {
    correctness: 'error',
    suspicious: 'error',
  },
  rules: {
    // Type-aware rules (need `oxlint --type-aware`): promise mistakes are
    // easy to make in async middleware, and exhaustive switches keep union
    // handling honest as the validator grows.
    'typescript/await-thenable': 'error',
    'typescript/no-floating-promises': 'error',
    'typescript/no-misused-promises': 'error',
    'typescript/no-unnecessary-type-assertion': 'error',
    'typescript/switch-exhaustiveness-check': 'error',
  },
  env: {
    builtin: true,
  },
  // test/smoke/ts is compiled by TypeScript 5.0 and uses options TS 7 removed.
  ignorePatterns: ['dist', 'coverage', 'test/smoke/ts'],
});
