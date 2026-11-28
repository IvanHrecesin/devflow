import { dashboardQuerySchema, type DashboardResponse } from '@devflow/shared';
import { Router } from 'express';
import { validateRequest } from '../../lib/validation.js';
import { getMembership } from '../workspaces/workspace-access.js';
import type { DashboardService } from './dashboard.service.js';

/** Mounted at /api/workspaces/:workspaceId/dashboard, behind the membership check. */
export function dashboardRouter(dashboard: DashboardService): Router {
  const router = Router({ mergeParams: true });

  router.get('/', async (req, res) => {
    const { query } = validateRequest(req, { query: dashboardQuerySchema });
    const body: DashboardResponse = await dashboard.get(getMembership(req), query);
    res.json(body);
  });

  return router;
}
