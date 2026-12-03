import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

// During `pnpm dev` the app calls the engine through this proxy, so it stays one origin.
const engineUrl = process.env.ENGINE_URL ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [
    react(),
    // Makes the app installable and keeps its files on the tablet, so it opens with no signal (ADR-003).
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['favicon.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'RapidMed Paramedic',
        short_name: 'RapidMed',
        description: 'Record vital signs with or without a signal, and find a hospital bed.',
        theme_color: '#c62828',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'],
        navigateFallback: '/index.html',
        // Never answer API calls from the cache: patient data is never cached (Cache-Control: no-store).
        navigateFallbackDenylist: [/^\/api\//, /^\/events/],
      },
    }),
  ],
  resolve: {
    alias: {
      '@rapidmed/contracts': fileURLToPath(new URL('../../packages/contracts/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: { '/api': engineUrl },
  },
  test: {
    // Node has Web Crypto; fake-indexeddb stands in for the browser's IndexedDB (see src/test/helpers.ts).
    environment: 'node',
    globals: true,
    include: ['src/**/*.test.ts'],
  },
});
