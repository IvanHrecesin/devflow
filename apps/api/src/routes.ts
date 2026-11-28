import { Router } from 'express';
import type { AppDeps } from './app.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { healthRouter } from './modules/health/health.routes.js';

/** Mounts every feature module under /api. */
export function apiRouter(deps: AppDeps): Router {
  const router = Router();
  const auth = createAuthService(deps);

  router.use('/health', healthRouter(deps.prisma));
  router.use('/auth', authRouter(auth, deps.env));
  return router;
}
