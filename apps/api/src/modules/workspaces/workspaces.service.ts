import { randomBytes } from 'node:crypto';
import type { Role, WorkspaceDetail, WorkspaceMemberItem, WorkspaceSummary } from '@devflow/shared';
import { AppError, conflict, forbidden, notFound } from '../../lib/errors.js';
import { pageArgs, toPage, type PaginationQuery } from '../../lib/pagination.js';
import type { Logger } from '../../lib/logger.js';
import { Prisma, type PrismaClient } from '../../lib/prisma.js';
import type { RealtimeHub } from '../../realtime/hub.js';
import type { FileStorage } from '../../storage/file-storage.js';
import { canGrantRole, canManageMember, hasRoleAtLeast } from './permissions.js';
import type { WorkspaceMembership } from './workspace-access.js';

type Tx = Prisma.TransactionClient;

const workspaceSelect = { id: true, name: true, slug: true, createdAt: true } as const;
type SelectedWorkspace = Prisma.WorkspaceGetPayload<{ select: typeof workspaceSelect }>;

function toSummary(workspace: SelectedWorkspace, role: Role): WorkspaceSummary {
  return { ...workspace, role, createdAt: workspace.createdAt.toISOString() };
}

const memberInclude = {
  user: { select: { id: true, name: true, email: true, avatarUrl: true } },
} as const;
type MemberRow = Prisma.WorkspaceMemberGetPayload<{ include: typeof memberInclude }>;

export function toMemberItem(row: MemberRow): WorkspaceMemberItem {
  return {
    id: row.id,
    userId: row.user.id,
    name: row.user.name,
    email: row.user.email,
    avatarUrl: row.user.avatarUrl,
    role: row.role,
    joinedAt: row.createdAt.toISOString(),
  };
}

/** "Acme Product Team!" → "acme-product-team". Never shorter than 3 chars. */
export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '') // combining accents left over by NFKD
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return slug.length >= 3 ? slug : 'workspace';
}

const randomSuffix = () => randomBytes(3).toString('hex');

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

const slugTaken = () => conflict('That URL is already taken. Choose another one.');
const lastOwner = () =>
  new AppError(
    409,
    'CONFLICT',
    'A workspace needs at least one owner. Make someone else an owner first.',
  );

/**
 * Serialises membership changes per workspace. Rules like "keep one owner"
 * read other rows, so two concurrent demotions must not interleave.
 */
async function lockWorkspace(tx: Tx, workspaceId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id = ${workspaceId}::uuid FOR UPDATE`;
}

async function loadMembers(tx: Tx, workspaceId: string, actorId: string, targetId: string) {
  const rows = await tx.workspaceMember.findMany({
    where: { workspaceId, userId: { in: [actorId, targetId] } },
    include: memberInclude,
  });
  const actor = rows.find((r) => r.userId === actorId);
  const target = rows.find((r) => r.userId === targetId);
  // The actor may have been removed since the request was authorised.
  if (!actor) throw notFound('Workspace');
  if (!target) throw notFound('Member');
  return { actor, target };
}

const countOwners = (tx: Tx, workspaceId: string) =>
  tx.workspaceMember.count({ where: { workspaceId, role: 'OWNER' } });

export type WorkspaceService = ReturnType<typeof createWorkspaceService>;

interface WorkspaceServiceDeps {
  prisma: PrismaClient;
  realtime: RealtimeHub;
  storage: FileStorage;
  logger: Logger;
}

export function createWorkspaceService({
  prisma,
  realtime,
  storage,
  logger,
}: WorkspaceServiceDeps) {
  async function toDetail(workspace: SelectedWorkspace, role: Role): Promise<WorkspaceDetail> {
    const memberCount = await prisma.workspaceMember.count({
      where: { workspaceId: workspace.id },
    });
    return { ...toSummary(workspace, role), memberCount };
  }

  return {
    async listForUser(userId: string): Promise<WorkspaceSummary[]> {
      const memberships = await prisma.workspaceMember.findMany({
        where: { userId },
        include: { workspace: { select: workspaceSelect } },
        orderBy: { workspace: { name: 'asc' } },
      });
      return memberships.map((m) => toSummary(m.workspace, m.role));
    },

    /** Creates the workspace with the caller as its first owner. */
    async create(userId: string, input: { name: string; slug?: string | undefined }) {
      const explicit = input.slug !== undefined;
      const base = input.slug ?? slugify(input.name);
      for (let attempt = 0; attempt < 5; attempt++) {
        const slug = attempt === 0 ? base : `${base.slice(0, 41)}-${randomSuffix()}`;
        try {
          const workspace = await prisma.workspace.create({
            data: {
              name: input.name,
              slug,
              createdById: userId,
              members: { create: { userId, role: 'OWNER' } },
            },
            select: workspaceSelect,
          });
          return toDetail(workspace, 'OWNER');
        } catch (error) {
          if (!isUniqueViolation(error)) throw error;
          if (explicit) throw slugTaken();
        }
      }
      throw slugTaken();
    },

    async get(membership: WorkspaceMembership): Promise<WorkspaceDetail> {
      const workspace = await prisma.workspace.findUniqueOrThrow({
        where: { id: membership.workspaceId },
        select: workspaceSelect,
      });
      return toDetail(workspace, membership.role);
    },

    async update(
      membership: WorkspaceMembership,
      input: { name?: string | undefined; slug?: string | undefined },
    ): Promise<WorkspaceDetail> {
      try {
        const workspace = await prisma.workspace.update({
          where: { id: membership.workspaceId },
          data: {
            ...(input.name !== undefined && { name: input.name }),
            ...(input.slug !== undefined && { slug: input.slug }),
          },
          select: workspaceSelect,
        });
        return await toDetail(workspace, membership.role);
      } catch (error) {
        if (isUniqueViolation(error)) throw slugTaken();
        throw error;
      }
    },

    /** Deletes the workspace and everything in it (cascades). */
    async remove(membership: WorkspaceMembership): Promise<void> {
      const { workspaceId } = membership;
      await prisma.workspace.delete({ where: { id: workspaceId } });
      realtime.closeWorkspace(workspaceId);
      // Attachment rows went with the cascade; remove their bytes too.
      await storage.deletePrefix(workspaceId).catch((err: unknown) => {
        logger.error({ err, workspaceId }, 'Failed to delete workspace files');
      });
    },

    async listMembers(workspaceId: string, page: PaginationQuery) {
      const rows = await prisma.workspaceMember.findMany({
        where: { workspaceId },
        include: memberInclude,
        orderBy: { id: 'asc' },
        ...pageArgs(page),
      });
      const { items, nextCursor } = toPage(rows, page.limit);
      return { items: items.map(toMemberItem), nextCursor };
    },

    /**
     * Changes a member's role. Others: the actor must outrank the target (or be
     * an owner) and be allowed to grant the new role. Self: only stepping down.
     */
    async changeRole(
      membership: WorkspaceMembership,
      targetUserId: string,
      role: Role,
    ): Promise<WorkspaceMemberItem> {
      const { workspaceId } = membership;
      return prisma.$transaction(async (tx) => {
        await lockWorkspace(tx, workspaceId);
        const { actor, target } = await loadMembers(
          tx,
          workspaceId,
          membership.userId,
          targetUserId,
        );
        if (target.role === role) return toMemberItem(target);

        const self = actor.userId === target.userId;
        const allowed = self
          ? !hasRoleAtLeast(role, target.role) // strictly lower
          : canManageMember(actor.role, target.role) && canGrantRole(actor.role, role);
        if (!allowed) throw forbidden();

        if (target.role === 'OWNER' && (await countOwners(tx, workspaceId)) === 1) {
          throw lastOwner();
        }

        const updated = await tx.workspaceMember.update({
          where: { id: target.id },
          data: { role },
          include: memberInclude,
        });
        await tx.activity.create({
          data: {
            workspaceId,
            actorId: actor.userId,
            type: 'MEMBER_ROLE_CHANGED',
            data: { userId: target.userId, name: target.user.name, from: target.role, to: role },
          },
        });
        return toMemberItem(updated);
      });
    },

    /**
     * Removes a member (or lets a member leave). Their access ends at once:
     * project memberships, task assignments and notifications in this
     * workspace go with the membership; authored content stays.
     */
    async removeMember(membership: WorkspaceMembership, targetUserId: string): Promise<void> {
      const { workspaceId } = membership;
      await prisma.$transaction(async (tx) => {
        await lockWorkspace(tx, workspaceId);
        const { actor, target } = await loadMembers(
          tx,
          workspaceId,
          membership.userId,
          targetUserId,
        );
        const self = actor.userId === target.userId;
        if (!self && !canManageMember(actor.role, target.role)) throw forbidden();
        if (target.role === 'OWNER' && (await countOwners(tx, workspaceId)) === 1) {
          throw lastOwner();
        }

        await tx.projectMember.deleteMany({
          where: { userId: target.userId, project: { workspaceId } },
        });
        await tx.task.updateMany({
          where: { workspaceId, assigneeId: target.userId },
          data: { assigneeId: null },
        });
        await tx.notification.deleteMany({ where: { workspaceId, userId: target.userId } });
        await tx.workspaceMember.delete({ where: { id: target.id } });
        await tx.activity.create({
          data: {
            workspaceId,
            actorId: actor.userId,
            type: 'MEMBER_REMOVED',
            data: { userId: target.userId, name: target.user.name, left: self },
          },
        });
      });
      realtime.revokeWorkspaceAccess(targetUserId, workspaceId);
    },
  };
}
