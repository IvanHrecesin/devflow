import type { Express } from 'express';
import { createApp, type AppDeps } from '../../src/app.js';
import { parseEnv, type Env } from '../../src/config/env.js';
import { createLogger } from '../../src/lib/logger.js';
import { getTestPrisma } from './db.js';
import { MemoryMailer } from './mailer.js';
import { resolveTestDatabaseUrl } from './test-database-url.js';

export const TEST_WEB_ORIGIN = 'http://localhost:5173';

export function createTestEnv(overrides: Record<string, string> = {}): Env {
  return parseEnv({
    NODE_ENV: 'test',
    DATABASE_URL: resolveTestDatabaseUrl(),
    WEB_ORIGIN: TEST_WEB_ORIGIN,
    JWT_ACCESS_SECRET: 'test-secret-that-is-long-enough-for-validation',
    ...overrides,
  });
}

/**
 * Builds the real app wired to the test database. Individual dependencies can
 * be replaced, e.g. a failing Prisma stub to exercise error paths.
 */
export function createTestApp(overrides: Partial<AppDeps> = {}): Express {
  const env = overrides.env ?? createTestEnv();
  return createApp({
    env,
    logger: createLogger(env),
    prisma: getTestPrisma(),
    mailer: new MemoryMailer(),
    ...overrides,
  });
}
