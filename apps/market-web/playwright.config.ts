import { defineConfig, devices } from '@playwright/test';

/**
 * Decided 2026-12-14 (issue #52): browser regression tests for the phone layout, at 390x844, in
 * all four looks. They run against the built app (`next start`) with the API mocked in the
 * browser (e2e/mock-api.ts), so they need no database. Files end in .pw.ts so Vitest skips them.
 */
const PORT = Number(process.env.E2E_PORT ?? 3110);

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.pw.ts',
  timeout: 60_000,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    ...devices['iPhone 13'],
    browserName: 'chromium',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    baseURL: `http://localhost:${PORT}`,
    locale: 'en-US',
    timezoneId: 'Asia/Seoul',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `pnpm exec next start --port ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
