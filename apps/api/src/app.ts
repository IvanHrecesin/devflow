import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Env } from './config/env.js';
import type { Logger } from './lib/logger.js';
import type { Mailer } from './lib/mailer.js';
import type { PrismaClient } from './lib/prisma.js';
import type { RealtimeHub } from './realtime/hub.js';
import type { FileStorage } from './storage/file-storage.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { requireJsonBody } from './middleware/require-json.js';
import { apiRouter } from './routes.js';

export interface AppDeps {
  env: Env;
  prisma: PrismaClient;
  logger: Logger;
  mailer: Mailer;
  storage: FileStorage;
  realtime: RealtimeHub;
}

const JSON_BODY_LIMIT = '100kb';
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/** The only route that accepts a non-JSON (multipart) body. Bearer-authenticated, so not CSRF-able. */
const UPLOAD_ROUTE = /^\/api\/workspaces\/[^/]+\/tasks\/[^/]+\/attachments\/?$/;

/**
 * Builds the Express app without binding a port, so tests can drive it with
 * Supertest and the server entry point stays trivial.
 */
export function createApp(deps: AppDeps): Express {
  const { env, logger } = deps;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY_HOPS);

  app.use(
    pinoHttp({
      logger,
      // Reuse a well-formed upstream request id (from a proxy) or mint one.
      genReqId(req, res) {
        const incoming = req.headers['x-request-id'];
        const id =
          typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming)
            ? incoming
            : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      customLogLevel(_req, res, err) {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' },
    }),
  );

  app.use(helmet());
  app.use(
    cors({
      origin: env.WEB_ORIGIN,
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id'],
      maxAge: 600,
    }),
  );

  // API responses carry private workspace data: never cache them.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use((req, res, next) => {
    if (req.method === 'POST' && UPLOAD_ROUTE.test(req.path)) {
      next();
      return;
    }
    requireJsonBody(req, res, next);
  });
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  app.use('/api', apiRouter(deps));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
