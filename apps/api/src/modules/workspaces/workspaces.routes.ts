import {
  createWorkspaceInputSchema,
  inviteMemberInputSchema,
  updateMemberRoleInputSchema,
  updateWorkspaceInputSchema,
  type InvitationItem,
  type InvitationResponse,
  type MemberResponse,
  type Paginated,
  type WorkspaceListResponse,
  type WorkspaceMemberItem,
  type WorkspaceResponse,
} from '@devflow/shared';
import { Router } from 'express';
import { z } from 'zod';
import { paginationQuerySchema } from '../../lib/pagination.js';
import type { PrismaClient } from '../../lib/prisma.js';
import { createLimiter, MINUTE_MS } from '../../lib/rate-limit.js';
import { validateRequest } from '../../lib/validation.js';
import { getAuth } from '../auth/auth.middleware.js';
import type { InvitationService } from '../invitations/invitations.service.js';
import { getMembership, requireRole, requireWorkspaceMember } from './workspace-access.js';
import type { WorkspaceService } from './workspaces.service.js';

const userParams = z.object({ userId: z.uuid() });
const invitationParams = z.object({ invitationId: z.uuid() });

interface Deps {
  prisma: PrismaClient;
  workspaces: WorkspaceService;
  invitations: InvitationService;
  /** Feature routers mounted under /:workspaceId (projects, tasks, …). */
  content: Record<string, Router>;
}

/** /api/workspaces — every route requires authentication (mounted behind requireAuth). */
export function workspacesRouter({ prisma, workspaces, invitations, content }: Deps): Router {
  const router = Router();
  const perUser = (identifier: string, limit: number) =>
    createLimiter({
      identifier,
      windowMs: 60 * MINUTE_MS,
      limit,
      keyGenerator: (req) => `user:${getAuth(req).userId}`,
    });
  const createLimit = perUser('workspace-create', 20);
  const inviteLimit = perUser('invite-create', 50);

  router.get('/', async (req, res) => {
    const body: WorkspaceListResponse = {
      items: await workspaces.listForUser(getAuth(req).userId),
    };
    res.json(body);
  });

  router.post('/', createLimit, async (req, res) => {
    const { body } = validateRequest(req, { body: createWorkspaceInputSchema });
    const response: WorkspaceResponse = {
      workspace: await workspaces.create(getAuth(req).userId, body),
    };
    res.status(201).json(response);
  });

  // Everything below is scoped to one workspace the caller belongs to.
  const scoped = Router({ mergeParams: true });
  router.use('/:workspaceId', requireWorkspaceMember(prisma), scoped);
  for (const [path, contentRouter] of Object.entries(content)) {
    scoped.use(path, contentRouter);
  }

  scoped.get('/', async (req, res) => {
    const body: WorkspaceResponse = { workspace: await workspaces.get(getMembership(req)) };
    res.json(body);
  });

  scoped.patch('/', requireRole('ADMIN'), async (req, res) => {
    const { body } = validateRequest(req, { body: updateWorkspaceInputSchema });
    const response: WorkspaceResponse = {
      workspace: await workspaces.update(getMembership(req), body),
    };
    res.json(response);
  });

  scoped.delete('/', requireRole('OWNER'), async (req, res) => {
    await workspaces.remove(getMembership(req));
    res.status(204).end();
  });

  // ─── Members ──────────────────────────────────────────────────────────────

  scoped.get('/members', async (req, res) => {
    const { query } = validateRequest(req, { query: paginationQuerySchema });
    const body: Paginated<WorkspaceMemberItem> = await workspaces.listMembers(
      getMembership(req).workspaceId,
      query,
    );
    res.json(body);
  });

  // Fine-grained rules (rank, self, last owner) are checked in the service.
  scoped.patch('/members/:userId', async (req, res) => {
    const { params, body } = validateRequest(req, {
      params: userParams,
      body: updateMemberRoleInputSchema,
    });
    const response: MemberResponse = {
      member: await workspaces.changeRole(getMembership(req), params.userId, body.role),
    };
    res.json(response);
  });

  scoped.delete('/members/:userId', async (req, res) => {
    const { params } = validateRequest(req, { params: userParams });
    await workspaces.removeMember(getMembership(req), params.userId);
    res.status(204).end();
  });

  // ─── Invitations ──────────────────────────────────────────────────────────

  scoped.get('/invitations', requireRole('ADMIN'), async (req, res) => {
    const { query } = validateRequest(req, { query: paginationQuerySchema });
    const body: Paginated<InvitationItem> = await invitations.listPending(
      getMembership(req).workspaceId,
      query,
    );
    res.json(body);
  });

  scoped.post('/invitations', requireRole('ADMIN'), inviteLimit, async (req, res) => {
    const { body } = validateRequest(req, { body: inviteMemberInputSchema });
    const response: InvitationResponse = {
      invitation: await invitations.create(getMembership(req), body),
    };
    res.status(201).json(response);
  });

  scoped.delete('/invitations/:invitationId', requireRole('ADMIN'), async (req, res) => {
    const { params } = validateRequest(req, { params: invitationParams });
    await invitations.revoke(getMembership(req).workspaceId, params.invitationId);
    res.status(204).end();
  });

  return router;
}
