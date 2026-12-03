import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Unit tests: no database needed. Run with `pnpm test`.
export default defineConfig({
  resolve: {
    // Tests read the shared shapes from their source, so they never need a build first.
    alias: {
      '@rapidmed/contracts': fileURLToPath(new URL('../../packages/contracts/src/index.ts', import.meta.url)),
    },
  },
  test: {
    globals: true,
    root: './',
    include: ['src/**/*.spec.ts'],
  },
});
