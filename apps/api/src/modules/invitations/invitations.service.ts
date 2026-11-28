import type { InvitationItem, InvitationPreview, Role, WorkspaceSummary } from '@devflow/shared';
import type { Env } from '../../config/env.js';
import { AppError, conflict, forbidden, notFound } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';
import type { Mailer } from '../../lib/mailer.js';
import { pageArgs, toPage, type PaginationQuery } from '../../lib/pagination.js';
import type { Prisma, PrismaClient } from '../../lib/prisma.js';
import { generateOpaqueToken, hashToken } from '../../lib/tokens.js';
import type { RealtimeHub } from '../../realtime/hub.js';
import { afterCommit } from '../../realtime/outbox.js';
import { canGrantRole } from '../workspaces/permissions.js';
import type { WorkspaceMembership } from '../workspaces/workspace-access.js';

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const invitationInclude = { invitedBy: { select: { id: true, name: true } } } as const;
type InvitationRow = Prisma.InvitationGetPayload<{ include: typeof invitationInclude }>;

function toItem(row: InvitationRow): InvitationItem {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    invitedBy: row.invitedBy,
  };
}

/** Pending = not accepted, not revoked, not expired. */
const pending = (now: Date) => ({
  acceptedAt: null,
  revokedAt: null,
  expiresAt: { gt: now },
});

// One message for unknown, used, revoked and expired tokens: nothing to probe.
const invalidInvitation = () =>
  new AppError(404, 'NOT_FOUND', 'This invitation is invalid or has expired.');

interface Deps {
  prisma: PrismaClient;
  env: Env;
  mailer: Mailer;
  logger: Logger;
  realtime: RealtimeHub;
}

export type InvitationService = ReturnType<typeof createInvitationService>;

export function createInvitationService({ prisma, env, mailer, logger, realtime }: Deps) {
  return {
    /**
     * Invites an email address. Re-inviting the same address replaces the
     * earlier invitation, so only the newest link works.
     */
    async create(
      membership: WorkspaceMembership,
      input: { email: string; role: Role },
    ): Promise<InvitationItem> {
      const { workspaceId } = membership;
      if (!canGrantRole(membership.role, input.role)) throw forbidden();

      const existing = await prisma.workspaceMember.findFirst({
        where: { workspaceId, user: { email: input.email } },
        select: { id: true },
      });
      if (existing) throw conflict('That person is already a member of this workspace.');

      const now = new Date();
      const token = generateOpaqueToken();
      const [, invitation, workspace] = await prisma.$transaction([
        prisma.invitation.updateMany({
          where: { workspaceId, email: input.email, ...pending(now) },
          data: { revokedAt: now },
        }),
        prisma.invitation.create({
          data: {
            workspaceId,
            email: input.email,
            role: input.role,
            tokenHash: hashToken(token),
            invitedById: membership.userId,
            expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
          },
          include: invitationInclude,
        }),
        prisma.workspace.findUniqueOrThrow({
          where: { id: workspaceId },
          select: { name: true },
        }),
      ]);

      // Token in the fragment: never sent to servers or leaked via Referer.
      const link = `${env.WEB_ORIGIN}/invite#token=${token}`;
      mailer
        .send({
          to: input.email,
          subject: `${invitation.invitedBy.name} invited you to ${workspace.name} on DevFlow`,
          text: [
            `${invitation.invitedBy.name} invited you to join ${workspace.name} on DevFlow.`,
            '',
            'Open this link to accept (it expires in 7 days):',
            '',
            link,
            '',
            'Sign in or create an account with this email address to join.',
          ].join('\n'),
        })
        .catch((err: unknown) => {
          logger.error({ err, invitationId: invitation.id }, 'Failed to send invitation email');
        });

      return toItem(invitation);
    },

    async listPending(workspaceId: string, page: PaginationQuery) {
      const rows = await prisma.invitation.findMany({
        where: { workspaceId, ...pending(new Date()) },
        include: invitationInclude,
        orderBy: { id: 'asc' },
        ...pageArgs(page),
      });
      const { items, nextCursor } = toPage(rows, page.limit);
      return { items: items.map(toItem), nextCursor };
    },

    async revoke(workspaceId: string, invitationId: string): Promise<void> {
      const { count } = await prisma.invitation.updateMany({
        where: { id: invitationId, workspaceId, ...pending(new Date()) },
        data: { revokedAt: new Date() },
      });
      if (count === 0) throw notFound('Invitation');
    },

    async preview(token: string): Promise<InvitationPreview> {
      const invitation = await prisma.invitation.findFirst({
        where: { tokenHash: hashToken(token), ...pending(new Date()) },
        include: {
          workspace: { select: { name: true, slug: true } },
          invitedBy: { select: { name: true } },
        },
      });
      if (!invitation) throw invalidInvitation();
      return {
        email: invitation.email,
        role: invitation.role,
        expiresAt: invitation.expiresAt.toISOString(),
        workspace: invitation.workspace,
        invitedBy: invitation.invitedBy,
      };
    },

    /**
     * Joins the workspace. The signed-in account's email must be the invited
     * one, so a forwarded or leaked link cannot be used by someone else.
     */
    async accept(userId: string, token: string): Promise<WorkspaceSummary> {
      const now = new Date();
      const onError = (err: unknown) => logger.error({ err }, 'Post-commit step failed');
      return afterCommit(realtime, onError, (outbox) =>
        prisma.$transaction(async (tx) => {
          const invitation = await tx.invitation.findFirst({
            where: { tokenHash: hashToken(token), ...pending(now) },
            include: {
              workspace: { select: { id: true, name: true, slug: true, createdAt: true } },
            },
          });
          if (!invitation) throw invalidInvitation();

          const user = await tx.user.findUniqueOrThrow({
            where: { id: userId },
            select: { email: true, name: true },
          });
          if (user.email !== invitation.email) {
            throw forbidden('This invitation was sent to a different email address.');
          }

          // Conditional claim: a concurrent accept or revoke wins at most once.
          const claimed = await tx.invitation.updateMany({
            where: { id: invitation.id, ...pending(now) },
            data: { acceptedAt: now },
          });
          if (claimed.count !== 1) throw invalidInvitation();

          const { workspace } = invitation;
          const existing = await tx.workspaceMember.findUnique({
            where: { workspaceId_userId: { workspaceId: workspace.id, userId } },
            select: { role: true },
          });
          // Already a member (e.g. joined via another invite): keep the current role.
          if (existing) {
            return {
              ...workspace,
              role: existing.role,
              createdAt: workspace.createdAt.toISOString(),
            };
          }

          await tx.workspaceMember.create({
            data: { workspaceId: workspace.id, userId, role: invitation.role },
          });
          await tx.activity.create({
            data: {
              workspaceId: workspace.id,
              actorId: userId,
              type: 'MEMBER_JOINED',
              data: { userId, name: user.name, role: invitation.role },
            },
          });
          const inviterStillMember = await tx.workspaceMember.findUnique({
            where: {
              workspaceId_userId: { workspaceId: workspace.id, userId: invitation.invitedById },
            },
            select: { id: true },
          });
          if (inviterStillMember) {
            const note = await tx.notification.create({
              data: {
                userId: invitation.invitedById,
                workspaceId: workspace.id,
                type: 'INVITATION_ACCEPTED',
                actorId: userId,
                data: { name: user.name, email: user.email },
              },
            });
            outbox.notifications([note]);
          }
          return {
            ...workspace,
            role: invitation.role,
            createdAt: workspace.createdAt.toISOString(),
          };
        }),
      );
    },
  };
}
