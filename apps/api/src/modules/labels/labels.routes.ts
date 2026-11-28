import {
  labelInputSchema,
  updateLabelInputSchema,
  type LabelItem,
  type LabelResponse,
} from '@devflow/shared';
import { Router } from 'express';
import { z } from 'zod';
import { validateRequest } from '../../lib/validation.js';
import { getMembership } from '../workspaces/workspace-access.js';
import type { LabelService } from './labels.service.js';

const labelParams = z.object({ labelId: z.uuid() });

/** Mounted at /api/workspaces/:workspaceId/labels, behind the membership check. */
export function labelsRouter(labels: LabelService): Router {
  const router = Router({ mergeParams: true });

  router.get('/', async (req, res) => {
    const body: { items: LabelItem[] } = {
      items: await labels.list(getMembership(req).workspaceId),
    };
    res.json(body);
  });

  router.post('/', async (req, res) => {
    const { body } = validateRequest(req, { body: labelInputSchema });
    const response: LabelResponse = { label: await labels.create(getMembership(req), body) };
    res.status(201).json(response);
  });

  router.patch('/:labelId', async (req, res) => {
    const { params, body } = validateRequest(req, {
      params: labelParams,
      body: updateLabelInputSchema,
    });
    const response: LabelResponse = {
      label: await labels.update(getMembership(req), params.labelId, body),
    };
    res.json(response);
  });

  router.delete('/:labelId', async (req, res) => {
    const { params } = validateRequest(req, { params: labelParams });
    await labels.remove(getMembership(req), params.labelId);
    res.status(204).end();
  });

  return router;
}
