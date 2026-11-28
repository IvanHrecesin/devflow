import { Router } from 'express';
import type { AppDeps } from './app.js';
import { activityRouter } from './modules/activity/activity.routes.js';
import { createActivityService } from './modules/activity/activity.service.js';
import {
  attachmentsRouter,
  taskAttachmentsRouter,
} from './modules/attachments/attachments.routes.js';
import { createAttachmentService } from './modules/attachments/attachments.service.js';
import { requireAuth } from './modules/auth/auth.middleware.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { createDashboardService } from './modules/dashboard/dashboard.service.js';
import { commentsRouter } from './modules/comments/comments.routes.js';
import { createCommentService } from './modules/comments/comments.service.js';
import { healthRouter } from './modules/health/health.routes.js';
import { invitationsRouter } from './modules/invitations/invitations.routes.js';
import { createInvitationService } from './modules/invitations/invitations.service.js';
import { labelsRouter } from './modules/labels/labels.routes.js';
import { createLabelService } from './modules/labels/labels.service.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { createNotificationService } from './modules/notifications/notifications.service.js';
import { projectsRouter } from './modules/projects/projects.routes.js';
import { createProjectService } from './modules/projects/projects.service.js';
import { tasksRouter } from './modules/tasks/tasks.routes.js';
import { createTaskService } from './modules/tasks/tasks.service.js';
import { workspacesRouter } from './modules/workspaces/workspaces.routes.js';
import { createWorkspaceService } from './modules/workspaces/workspaces.service.js';

/** Mounts every feature module under /api. */
export function apiRouter(deps: AppDeps): Router {
  const router = Router();
  const auth = createAuthService(deps);
  const workspaces = createWorkspaceService(deps);
  const invitations = createInvitationService(deps);
  const attachments = createAttachmentService(deps);
  const authenticated = requireAuth(auth);

  router.use('/health', healthRouter(deps.prisma));
  router.use('/auth', authRouter(auth, deps.env));
  router.use('/invitations', invitationsRouter(invitations, authenticated));
  router.use('/notifications', authenticated, notificationsRouter(createNotificationService(deps)));
  router.use(
    '/workspaces',
    authenticated,
    workspacesRouter({
      prisma: deps.prisma,
      workspaces,
      invitations,
      // Order matters: the nested task routes must precede the generic /tasks router.
      content: {
        '/projects': projectsRouter(createProjectService(deps)),
        '/tasks/:taskId/comments': commentsRouter(createCommentService(deps)),
        '/tasks/:taskId/attachments': taskAttachmentsRouter(attachments),
        '/tasks': tasksRouter(createTaskService(deps)),
        '/attachments': attachmentsRouter(attachments),
        '/labels': labelsRouter(createLabelService(deps)),
        '/activity': activityRouter(createActivityService(deps)),
        '/dashboard': dashboardRouter(createDashboardService(deps)),
      },
    }),
  );
  return router;
}
