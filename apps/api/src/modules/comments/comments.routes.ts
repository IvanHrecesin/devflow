import {
  commentInputSchema,
  type CommentItem,
  type CommentResponse,
  type Paginated,
} from '@devflow/shared';
import { Router } from 'express';
import { z } from 'zod';
import { paginationQuerySchema } from '../../lib/pagination.js';
import { validateRequest } from '../../lib/validation.js';
import { getMembership } from '../workspaces/workspace-access.js';
import type { CommentService } from './comments.service.js';

const taskParams = z.object({ taskId: z.uuid() });
const commentParams = taskParams.extend({ commentId: z.uuid() });

/** Mounted at /api/workspaces/:workspaceId/tasks/:taskId/comments. */
export function commentsRouter(comments: CommentService): Router {
  const router = Router({ mergeParams: true });

  router.get('/', async (req, res) => {
    const { params, query } = validateRequest(req, {
      params: taskParams,
      query: paginationQuerySchema,
    });
    const body: Paginated<CommentItem> = await comments.list(
      getMembership(req),
      params.taskId,
      query,
    );
    res.json(body);
  });

  router.post('/', async (req, res) => {
    const { params, body } = validateRequest(req, { params: taskParams, body: commentInputSchema });
    const response: CommentResponse = {
      comment: await comments.create(getMembership(req), params.taskId, body.body),
    };
    res.status(201).json(response);
  });

  router.patch('/:commentId', async (req, res) => {
    const { params, body } = validateRequest(req, {
      params: commentParams,
      body: commentInputSchema,
    });
    const response: CommentResponse = {
      comment: await comments.update(
        getMembership(req),
        params.taskId,
        params.commentId,
        body.body,
      ),
    };
    res.json(response);
  });

  router.delete('/:commentId', async (req, res) => {
    const { params } = validateRequest(req, { params: commentParams });
    await comments.remove(getMembership(req), params.taskId, params.commentId);
    res.status(204).end();
  });

  return router;
}
