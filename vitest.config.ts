import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // EOV logs unknown formats and invalid specs to stderr and has no option
    // to turn that off. The parity cases already check its results.
    onConsoleLog(_log, type, entity) {
      const isEovTest = entity?.type === 'test' && entity.fullName.startsWith('eov-');
      return !(type === 'stderr' && isEovTest);
    },
  },
});
