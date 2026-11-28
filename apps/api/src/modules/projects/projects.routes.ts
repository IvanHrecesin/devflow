import {
  addProjectMemberInputSchema,
  createProjectInputSchema,
  projectListQuerySchema,
  updateProjectInputSchema,
  type Paginated,
  type ProjectItem,
  type ProjectMemberItem,
  type ProjectResponse,
} from '@devflow/shared';
import { Router } from 'express';
import { z } from 'zod';
import { paginationQuerySchema } from '../../lib/pagination.js';
import { validateRequest } from '../../lib/validation.js';
import { getMembership, requireRole } from '../workspaces/workspace-access.js';
import type { ProjectService } from './projects.service.js';

const projectParams = z.object({ projectId: z.uuid() });
const projectMemberParams = projectParams.extend({ userId: z.uuid() });

/** Mounted at /api/workspaces/:workspaceId/projects, behind the membership check. */
export function projectsRouter(projects: ProjectService): Router {
  const router = Router({ mergeParams: true });

  router.get('/', async (req, res) => {
    const { query } = validateRequest(req, {
      query: paginationQuerySchema.extend(projectListQuerySchema.shape),
    });
    const body: Paginated<ProjectItem> = await projects.list(
      getMembership(req),
      query.archived,
      query,
    );
    res.json(body);
  });

  router.post('/', async (req, res) => {
    const { body } = validateRequest(req, { body: createProjectInputSchema });
    const response: ProjectResponse = { project: await projects.create(getMembership(req), body) };
    res.status(201).json(response);
  });

  router.get('/:projectId', async (req, res) => {
    const { params } = validateRequest(req, { params: projectParams });
    const body: ProjectResponse = {
      project: await projects.get(getMembership(req), params.projectId),
    };
    res.json(body);
  });

  router.patch('/:projectId', async (req, res) => {
    const { params, body } = validateRequest(req, {
      params: projectParams,
      body: updateProjectInputSchema,
    });
    const response: ProjectResponse = {
      project: await projects.update(getMembership(req), params.projectId, body),
    };
    res.json(response);
  });

  for (const [path, archived] of [
    ['archive', true],
    ['unarchive', false],
  ] as const) {
    router.post(`/:projectId/${path}`, requireRole('ADMIN'), async (req, res) => {
      const { params } = validateRequest(req, { params: projectParams });
      const response: ProjectResponse = {
        project: await projects.setArchived(getMembership(req), params.projectId, archived),
      };
      res.json(response);
    });
  }

  router.get('/:projectId/members', async (req, res) => {
    const { params, query } = validateRequest(req, {
      params: projectParams,
      query: paginationQuerySchema,
    });
    const body: Paginated<ProjectMemberItem> = await projects.listMembers(
      getMembership(req),
      params.projectId,
      query,
    );
    res.json(body);
  });

  router.post('/:projectId/members', async (req, res) => {
    const { params, body } = validateRequest(req, {
      params: projectParams,
      body: addProjectMemberInputSchema,
    });
    await projects.addMember(getMembership(req), params.projectId, body.userId);
    res.status(204).end();
  });

  router.delete('/:projectId/members/:userId', async (req, res) => {
    const { params } = validateRequest(req, { params: projectMemberParams });
    await projects.removeMember(getMembership(req), params.projectId, params.userId);
    res.status(204).end();
  });

  return router;
}
