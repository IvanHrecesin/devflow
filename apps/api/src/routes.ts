import { Router } from 'express';
import type { AppDeps } from './app.js';
import { healthRouter } from './modules/health/health.routes.js';

/** Mounts every feature module under /api. */
export function apiRouter(deps: AppDeps): Router {
  const router = Router();
  router.use('/health', healthRouter(deps.prisma));
  return router;
}
