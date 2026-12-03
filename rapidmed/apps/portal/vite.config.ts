import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// During `pnpm dev` the portal calls the engine through this proxy, so cookies and
// the live stream (/events) work on one origin, as they do behind Caddy.
const engineUrl = process.env.ENGINE_URL ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@rapidmed/contracts': fileURLToPath(new URL('../../packages/contracts/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 5174,
    proxy: { '/api': engineUrl, '/events': engineUrl },
  },
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.test.ts'],
  },
});
