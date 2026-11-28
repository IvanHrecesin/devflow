import type { Role } from '@devflow/shared';
import type { Request, RequestHandler } from 'express';
import { z } from 'zod';
import { forbidden, notFound } from '../../lib/errors.js';
import type { PrismaClient } from '../../lib/prisma.js';
import { validateRequest } from '../../lib/validation.js';
import { getAuth } from '../auth/auth.middleware.js';
import { hasRoleAtLeast } from './permissions.js';

export interface WorkspaceMembership {
  workspaceId: string;
  userId: string;
  role: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Express's own augmentation point
  namespace Express {
    interface Request {
      /** Set by requireWorkspaceMember. Use `getMembership(req)` in handlers. */
      membership?: WorkspaceMembership;
    }
  }
}

const workspaceParams = z.object({ workspaceId: z.uuid() });

/**
 * Loads the caller's membership of `:workspaceId`. Non-members get the same
 * 404 as a workspace that does not exist, so ids of other tenants' workspaces
 * cannot be probed. Must run after requireAuth.
 */
export function requireWorkspaceMember(prisma: PrismaClient): RequestHandler {
  return async (req, _res, next) => {
    const { params } = validateRequest(req, { params: workspaceParams });
    const { userId } = getAuth(req);
    const member = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: params.workspaceId, userId } },
      select: { role: true },
    });
    if (!member) throw notFound('Workspace');
    req.membership = { workspaceId: params.workspaceId, userId, role: member.role };
    next();
  };
}

/** 403 unless the caller's workspace role is at least `minimum`. */
export function requireRole(minimum: Role): RequestHandler {
  return (req, _res, next) => {
    if (!hasRoleAtLeast(getMembership(req).role, minimum)) throw forbidden();
    next();
  };
}

export function getMembership(req: Request): WorkspaceMembership {
  if (!req.membership) {
    throw new Error('getMembership() called on a route without requireWorkspaceMember');
  }
  return req.membership;
}
