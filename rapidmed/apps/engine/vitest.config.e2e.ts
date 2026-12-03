import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Integration tests: they start the whole engine against a real PostgreSQL.
// Set DATABASE_URL first, for example with the Compose database:
//   docker compose up -d db
//   DATABASE_URL=postgres://rapidmed:rapidmed@localhost:5433/rapidmed pnpm test:e2e
export default defineConfig({
  resolve: {
    alias: {
      '@rapidmed/contracts': fileURLToPath(new URL('../../packages/contracts/src/index.ts', import.meta.url)),
    },
  },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
