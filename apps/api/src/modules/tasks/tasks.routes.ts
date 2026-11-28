import {
  createTaskInputSchema,
  moveTaskInputSchema,
  taskListQuerySchema,
  updateTaskInputSchema,
  type Paginated,
  type TaskItem,
  type TaskResponse,
} from '@devflow/shared';
import { Router } from 'express';
import { z } from 'zod';
import { paginationQuerySchema } from '../../lib/pagination.js';
import { validateRequest } from '../../lib/validation.js';
import { getMembership } from '../workspaces/workspace-access.js';
import type { TaskService } from './tasks.service.js';

const taskParams = z.object({ taskId: z.uuid() });
const listQuery = z.intersection(paginationQuerySchema, taskListQuerySchema);

/** Mounted at /api/workspaces/:workspaceId/tasks, behind the membership check. */
export function tasksRouter(tasks: TaskService): Router {
  const router = Router({ mergeParams: true });

  /** Search and filters; with ?projectId=…&status=…&sort=position it serves a board column. */
  router.get('/', async (req, res) => {
    const { query } = validateRequest(req, { query: listQuery });
    const body: Paginated<TaskItem> = await tasks.list(getMembership(req), query, query);
    res.json(body);
  });

  router.post('/', async (req, res) => {
    const { body } = validateRequest(req, { body: createTaskInputSchema });
    const response: TaskResponse = { task: await tasks.create(getMembership(req), body) };
    res.status(201).json(response);
  });

  router.get('/:taskId', async (req, res) => {
    const { params } = validateRequest(req, { params: taskParams });
    const body: TaskResponse = { task: await tasks.get(getMembership(req), params.taskId) };
    res.json(body);
  });

  router.patch('/:taskId', async (req, res) => {
    const { params, body } = validateRequest(req, {
      params: taskParams,
      body: updateTaskInputSchema,
    });
    const response: TaskResponse = {
      task: await tasks.update(getMembership(req), params.taskId, body),
    };
    res.json(response);
  });

  router.post('/:taskId/move', async (req, res) => {
    const { params, body } = validateRequest(req, {
      params: taskParams,
      body: moveTaskInputSchema,
    });
    const response: TaskResponse = {
      task: await tasks.move(getMembership(req), params.taskId, body),
    };
    res.json(response);
  });

  router.delete('/:taskId', async (req, res) => {
    const { params } = validateRequest(req, { params: taskParams });
    await tasks.remove(getMembership(req), params.taskId);
    res.status(204).end();
  });

  return router;
}
