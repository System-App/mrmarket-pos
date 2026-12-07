import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// MRM_NS lets a test build use a separate database name, so test data never
// mixes with the market's real data on the same origin.
const namespace = process.env.MRM_NS || 'mrmarket-pos';
const base = process.env.MRM_BASE || '/mrmarket-pos/';

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __DB_NAMESPACE__: JSON.stringify(namespace),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    preact(),
    VitePWA({
      // The laptop app never swaps versions on its own: the manager approves
      // each update after a backup. The phone app updates silently.
      registerType: 'prompt',
      injectRegister: false,
      manifest: false,
      strategies: 'generateSW',
      filename: 'sw.js',
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,webp,svg,ico,webmanifest,wasm,cmd,ps1,txt}'],
        globIgnores: ['m/splash/**'],
        navigateFallback: null,
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        clientsClaim: false,
        skipWaiting: false,
      },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        mobile: resolve(import.meta.dirname, 'm/index.html'),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    setupFiles: ['tests/unit/setup.ts'],
  },
} as never);
