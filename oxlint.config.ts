import { defineConfig } from 'oxlint';

const runtimeNeutral = '`src/core/` must run on Bun, Deno and Workers.';

export default defineConfig({
  plugins: ['typescript', 'unicorn', 'oxc', 'import', 'vitest'],
  categories: {
    correctness: 'error',
    suspicious: 'error',
    perf: 'error',
  },
  options: {
    typeAware: true,
    typeCheck: true,
    denyWarnings: true,
    reportUnusedDisableDirectives: 'error',
  },
  rules: {
    'typescript/await-thenable': 'error',
    'typescript/ban-ts-comment': ['error', { 'ts-expect-error': 'allow-with-description' }],
    'typescript/no-deprecated': 'error',
    'typescript/no-explicit-any': 'error',
    'typescript/no-floating-promises': 'error',
    'typescript/no-misused-promises': 'error',
    'typescript/no-non-null-assertion': 'error',
    'typescript/no-unnecessary-type-assertion': 'error',
    'typescript/no-unsafe-argument': 'error',
    'typescript/no-unsafe-assignment': 'error',
    'typescript/no-unsafe-call': 'error',
    'typescript/no-unsafe-member-access': 'error',
    'typescript/no-unsafe-return': 'error',
    'typescript/only-throw-error': 'error',
    'typescript/prefer-nullish-coalescing': 'error',
    'typescript/prefer-promise-reject-errors': 'error',
    'typescript/return-await': ['error', 'in-try-catch'],
    'typescript/switch-exhaustiveness-check': 'error',
    'import/extensions': ['error', 'always', { ignorePackages: true }],
    'import/no-default-export': 'error',
    'import/no-mutable-exports': 'error',
    'no-param-reassign': ['error', { props: true }],
    'unicorn/no-abusive-eslint-disable': 'error',
  },
  overrides: [
    {
      files: ['src/**'],
      rules: { 'no-console': 'error' },
    },
    {
      files: ['src/core/**'],
      rules: {
        'import/no-nodejs-modules': 'error',
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              { group: ['express', 'express/*', 'hono', 'hono/*'], message: runtimeNeutral },
              {
                group: ['**/adapters/**', '../**/{index,express,fetch,hono}.ts'],
                message: 'Adapters and entry points import the core, never the reverse.',
              },
            ],
          },
        ],
        'no-restricted-globals': [
          'error',
          ...['Buffer', 'process', 'require', 'setImmediate', '__dirname', '__filename'].map(
            (name) => ({ name, message: runtimeNeutral }),
          ),
        ],
      },
    },
    {
      files: ['*.config.ts', 'docs/.vitepress/config.ts', 'docs/.vitepress/theme/index.ts'],
      rules: { 'import/no-default-export': 'off' },
    },
    {
      // No tsconfig covers these scripts, so every value is untyped.
      files: ['test/smoke/**'],
      rules: {
        'typescript/no-unsafe-argument': 'off',
        'typescript/no-unsafe-assignment': 'off',
        'typescript/no-unsafe-call': 'off',
        'typescript/no-unsafe-member-access': 'off',
        'typescript/no-unsafe-return': 'off',
      },
    },
  ],
  env: {
    builtin: true,
  },
  ignorePatterns: ['dist', 'coverage', 'test/smoke/ts'],
});
