import { defineConfig } from '@playwright/test';

// End-to-end checks against the production build (vite preview).
// Locally the system Chrome is used; in CI Playwright's own Chromium.
const chrome = process.env.CI ? undefined : '/usr/bin/google-chrome';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173/mrmarket-pos/',
    viewport: { width: 1366, height: 768 },
    locale: 'en-US',
    timezoneId: 'Asia/Baghdad',
    launchOptions: chrome ? { executablePath: chrome } : {},
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/mrmarket-pos/',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
