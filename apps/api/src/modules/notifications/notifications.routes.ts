import {
  markAllReadInputSchema,
  notificationListQuerySchema,
  unreadCountQuerySchema,
  type NotificationItem,
  type Paginated,
  type UnreadCountResponse,
} from '@devflow/shared';
import { Router } from 'express';
import { z } from 'zod';
import { paginationQuerySchema } from '../../lib/pagination.js';
import { validateRequest } from '../../lib/validation.js';
import { getAuth } from '../auth/auth.middleware.js';
import type { NotificationService } from './notifications.service.js';

const listQuery = paginationQuerySchema.extend(notificationListQuerySchema.shape);
const idParams = z.object({ notificationId: z.uuid() });

/** /api/notifications — the signed-in user's own notifications (behind requireAuth). */
export function notificationsRouter(notifications: NotificationService): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const { query } = validateRequest(req, { query: listQuery });
    const body: Paginated<NotificationItem> = await notifications.list(
      getAuth(req).userId,
      query,
      query,
    );
    res.json(body);
  });

  router.get('/unread-count', async (req, res) => {
    const { query } = validateRequest(req, { query: unreadCountQuerySchema });
    const body: UnreadCountResponse = {
      count: await notifications.unreadCount(getAuth(req).userId, query.workspaceId),
    };
    res.json(body);
  });

  router.post('/read-all', async (req, res) => {
    const { body } = validateRequest(req, { body: markAllReadInputSchema });
    const updated = await notifications.markAllRead(getAuth(req).userId, body.workspaceId);
    res.json({ updated });
  });

  router.post('/:notificationId/read', async (req, res) => {
    const { params } = validateRequest(req, { params: idParams });
    const notification = await notifications.markRead(getAuth(req).userId, params.notificationId);
    res.json({ notification });
  });

  return router;
}
