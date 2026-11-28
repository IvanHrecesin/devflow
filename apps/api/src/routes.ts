import { Router } from 'express';
import type { AppDeps } from './app.js';
import { requireAuth } from './modules/auth/auth.middleware.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { healthRouter } from './modules/health/health.routes.js';
import { invitationsRouter } from './modules/invitations/invitations.routes.js';
import { createInvitationService } from './modules/invitations/invitations.service.js';
import { workspacesRouter } from './modules/workspaces/workspaces.routes.js';
import { createWorkspaceService } from './modules/workspaces/workspaces.service.js';

/** Mounts every feature module under /api. */
export function apiRouter(deps: AppDeps): Router {
  const router = Router();
  const auth = createAuthService(deps);
  const workspaces = createWorkspaceService(deps);
  const invitations = createInvitationService(deps);
  const authenticated = requireAuth(auth);

  router.use('/health', healthRouter(deps.prisma));
  router.use('/auth', authRouter(auth, deps.env));
  router.use('/invitations', invitationsRouter(invitations, authenticated));
  router.use(
    '/workspaces',
    authenticated,
    workspacesRouter({ prisma: deps.prisma, workspaces, invitations }),
  );
  return router;
}
