import { defineConfig, devices } from '@playwright/test';
import { API_PORT, apiServerEnv, BASE_URL, EXTERNAL_BASE_URL, WEB_PORT } from './env';

/**
 * End-to-end tests in a real browser against the real API and database.
 *   pnpm services:up && pnpm test:e2e            (starts its own servers)
 *   E2E_BASE_URL=http://localhost:8080 pnpm test:e2e   (the Docker stack)
 */
export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  // One database and per-IP rate limits: run serially.
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 7_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: EXTERNAL_BASE_URL
    ? undefined
    : [
        {
          name: 'api',
          command: 'pnpm --filter @devflow/api exec tsx --conditions=development src/server.ts',
          cwd: '..',
          // Port, not /api/health: the servers start before the global setup has
          // created and migrated the e2e database (the API connects lazily).
          port: API_PORT,
          env: apiServerEnv(),
          reuseExistingServer: false,
          timeout: 60_000,
        },
        {
          name: 'web',
          command: `pnpm --filter @devflow/web exec vite --port ${WEB_PORT} --strictPort`,
          cwd: '..',
          url: `http://localhost:${WEB_PORT}`,
          env: {
            ...(process.env as Record<string, string>),
            VITE_API_PROXY_TARGET: `http://localhost:${API_PORT}`,
          },
          reuseExistingServer: false,
          timeout: 60_000,
        },
      ],
});
