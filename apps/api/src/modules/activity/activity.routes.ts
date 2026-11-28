import { activityListQuerySchema, type ActivityItem, type Paginated } from '@devflow/shared';
import { Router } from 'express';
import { paginationQuerySchema } from '../../lib/pagination.js';
import { validateRequest } from '../../lib/validation.js';
import { getMembership } from '../workspaces/workspace-access.js';
import type { ActivityService } from './activity.service.js';

/** Mounted at /api/workspaces/:workspaceId/activity, behind the membership check. */
export function activityRouter(activity: ActivityService): Router {
  const router = Router({ mergeParams: true });

  router.get('/', async (req, res) => {
    const { query } = validateRequest(req, {
      query: paginationQuerySchema.extend(activityListQuerySchema.shape),
    });
    const body: Paginated<ActivityItem> = await activity.list(
      getMembership(req).workspaceId,
      query,
      query,
    );
    res.json(body);
  });

  return router;
}
