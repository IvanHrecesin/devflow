import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Settings shared by the Playwright config and the global setup.
 *
 * By default the tests start their own API and web dev servers on spare
 * ports against a dedicated `devflow_e2e` database, reset and seeded before
 * the run. Set E2E_BASE_URL (e.g. http://localhost:8080 for the Docker stack)
 * to test an already-running deployment instead; then nothing is reset.
 */
const rootEnv = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export const API_PORT = Number(process.env.E2E_API_PORT ?? 4310);
export const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5310);
export const EXTERNAL_BASE_URL = process.env.E2E_BASE_URL;
export const BASE_URL = EXTERNAL_BASE_URL ?? `http://localhost:${WEB_PORT}`;
export const MAILPIT_URL =
  process.env.E2E_MAILPIT_URL ?? `http://localhost:${process.env.MAILPIT_UI_PORT ?? 8025}`;

/** The dev DATABASE_URL with its database swapped for devflow_e2e. */
export function e2eDatabaseUrl(): string {
  const source = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!source) throw new Error('Set DATABASE_URL (see .env.example) or E2E_DATABASE_URL.');
  const url = new URL(source);
  if (!process.env.E2E_DATABASE_URL) url.pathname = '/devflow_e2e';
  if (!url.pathname.endsWith('_e2e')) {
    throw new Error(
      `Refusing to use ${url.pathname.slice(1)}: the e2e database name must end in _e2e.`,
    );
  }
  return url.toString();
}

/** Environment for the API server started by Playwright. */
export function apiServerEnv(): Record<string, string> {
  return {
    ...(process.env as Record<string, string>),
    NODE_ENV: 'development',
    LOG_LEVEL: 'warn',
    API_PORT: String(API_PORT),
    DATABASE_URL: e2eDatabaseUrl(),
    WEB_ORIGIN: `http://localhost:${WEB_PORT}`,
  };
}
