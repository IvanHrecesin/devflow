import {
  invitationTokenInputSchema,
  type AcceptInvitationResponse,
  type InvitationPreviewResponse,
} from '@devflow/shared';
import { Router, type RequestHandler } from 'express';
import { createLimiter, MINUTE_MS } from '../../lib/rate-limit.js';
import { validateRequest } from '../../lib/validation.js';
import { getAuth } from '../auth/auth.middleware.js';
import type { InvitationService } from './invitations.service.js';

/**
 * /api/invitations — the invitee's side. Tokens travel in POST bodies, never
 * in URLs, so they do not end up in access logs.
 */
export function invitationsRouter(
  invitations: InvitationService,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(
    createLimiter({ identifier: 'invitation-token', windowMs: 15 * MINUTE_MS, limit: 30 }),
  );

  // Public: the invitee may not have an account yet.
  router.post('/preview', async (req, res) => {
    const { body } = validateRequest(req, { body: invitationTokenInputSchema });
    const response: InvitationPreviewResponse = {
      invitation: await invitations.preview(body.token),
    };
    res.json(response);
  });

  router.post('/accept', requireAuth, async (req, res) => {
    const { body } = validateRequest(req, { body: invitationTokenInputSchema });
    const response: AcceptInvitationResponse = {
      workspace: await invitations.accept(getAuth(req).userId, body.token),
    };
    res.json(response);
  });

  return router;
}
