import { createApp } from './app.js';
import { EnvValidationError, getEnv, type Env } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { createSmtpMailer } from './lib/mailer.js';
import { resolve } from 'node:path';
import { createPrismaClient } from './lib/prisma.js';
import { createRealtimeHub } from './realtime/hub.js';
import { createSocketServer } from './realtime/socket-server.js';
import { LocalFileStorage } from './storage/file-storage.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

function loadEnvOrExit(): Env {
  try {
    return getEnv();
  } catch (error) {
    if (error instanceof EnvValidationError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

const env = loadEnvOrExit();
const logger = createLogger(env);
const prisma = createPrismaClient(env.DATABASE_URL);
const mailer = createSmtpMailer(env);
// Relative paths resolve against the API's working directory (apps/api).
const storage = new LocalFileStorage(resolve(env.STORAGE_LOCAL_DIR));
const realtime = createRealtimeHub();
const deps = { env, prisma, logger, mailer, storage, realtime };
const app = createApp(deps);

const server = app.listen(env.API_PORT, () => {
  logger.info({ port: env.API_PORT, env: env.NODE_ENV }, 'DevFlow API listening');
});

const io = createSocketServer(server, deps);

server.on('error', (err) => {
  logger.fatal({ err }, 'HTTP server failed to start');
  process.exit(1);
});

let shuttingDown = false;

/** Stop accepting connections, let in-flight requests finish, then disconnect. */
function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down');

  const forceExit = setTimeout(() => {
    logger.error('Graceful shutdown timed out; forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();

  // Closing Socket.IO also closes the HTTP server.
  void io.close((closeError) => {
    mailer.close();
    prisma
      .$disconnect()
      .catch((err: unknown) => logger.error({ err }, 'Error disconnecting from database'))
      .finally(() => process.exit(closeError ? 1 : 0));
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});
