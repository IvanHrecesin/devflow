import type {
  CreateProjectInput,
  ProjectItem,
  ProjectMemberItem,
  ProjectStatus,
  ProjectTaskCounts,
} from '@devflow/shared';
import { formatNullableDate, parseDateOnly, todayUtc } from '../../lib/dates.js';
import { badRequest, conflict, forbidden, notFound, ValidationError } from '../../lib/errors.js';
import { pageArgs, toPage, type PaginationQuery } from '../../lib/pagination.js';
import { Prisma, type PrismaClient } from '../../lib/prisma.js';
import type { RealtimeHub } from '../../realtime/hub.js';
import { toUserRef, userRefSelect, type Tx } from '../../lib/selects.js';
import { diffFields } from '../activity/activity.service.js';
import { canEditProject } from '../workspaces/permissions.js';
import type { WorkspaceMembership } from '../workspaces/workspace-access.js';

export const archivedProject = () =>
  conflict('This project is archived. Unarchive it to make changes.');

const projectInclude = (userId: string) =>
  ({
    createdBy: { select: userRefSelect },
    members: { where: { userId }, select: { id: true } },
    _count: { select: { members: true } },
  }) as const;
type ProjectRow = Prisma.ProjectGetPayload<{ include: ReturnType<typeof projectInclude> }>;

const emptyCounts = (): ProjectTaskCounts => ({ total: 0, done: 0, overdue: 0 });

/** Task totals for many projects in two grouped queries. */
export async function taskCounts(
  prisma: PrismaClient | Tx,
  projectIds: string[],
): Promise<Map<string, ProjectTaskCounts>> {
  const counts = new Map(projectIds.map((id) => [id, emptyCounts()]));
  if (projectIds.length === 0) return counts;
  // Sequential on purpose: this also runs inside interactive transactions,
  // where queries must not overlap on the one connection.
  const byStatus = await prisma.task.groupBy({
    by: ['projectId', 'status'],
    where: { projectId: { in: projectIds } },
    _count: { _all: true },
  });
  const overdue = await prisma.task.groupBy({
    by: ['projectId'],
    where: {
      projectId: { in: projectIds },
      status: { not: 'DONE' },
      dueDate: { lt: todayUtc() },
    },
    _count: { _all: true },
  });
  for (const row of byStatus) {
    const c = counts.get(row.projectId);
    if (!c) continue;
    c.total += row._count._all;
    if (row.status === 'DONE') c.done += row._count._all;
  }
  for (const row of overdue) {
    const c = counts.get(row.projectId);
    if (c) c.overdue = row._count._all;
  }
  return counts;
}

function toItem(row: ProjectRow, counts: ProjectTaskCounts): ProjectItem {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    status: row.status,
    startDate: formatNullableDate(row.startDate),
    targetDate: formatNullableDate(row.targetDate),
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    createdBy: toUserRef(row.createdBy),
    memberCount: row._count.members,
    isMember: row.members.length > 0,
    taskCounts: counts,
  };
}

/** 400 unless every id is a member of the workspace. */
export async function assertWorkspaceMembers(
  db: PrismaClient | Tx,
  workspaceId: string,
  userIds: string[],
  field: string,
): Promise<void> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return;
  const found = await db.workspaceMember.count({
    where: { workspaceId, userId: { in: unique } },
  });
  if (found !== unique.length) {
    throw new ValidationError([{ path: field, message: 'Must be a member of this workspace.' }]);
  }
}

export interface UpdateProjectData {
  name?: string | undefined;
  description?: string | null | undefined;
  status?: ProjectStatus | undefined;
  startDate?: string | null | undefined;
  targetDate?: string | null | undefined;
}

function createProjectCore({ prisma }: { prisma: PrismaClient }) {
  async function loadRow(
    membership: WorkspaceMembership,
    projectId: string,
    db: PrismaClient | Tx = prisma,
  ) {
    const row = await db.project.findFirst({
      where: { id: projectId, workspaceId: membership.workspaceId },
      include: projectInclude(membership.userId),
    });
    if (!row) throw notFound('Project');
    return row;
  }

  async function single(row: ProjectRow, db: PrismaClient | Tx = prisma): Promise<ProjectItem> {
    const counts = await taskCounts(db, [row.id]);
    return toItem(row, counts.get(row.id) ?? emptyCounts());
  }

  function assertCanEdit(membership: WorkspaceMembership, row: ProjectRow) {
    if (!canEditProject(membership.role, row.members.length > 0)) throw forbidden();
  }

  return {
    async list(
      membership: WorkspaceMembership,
      archived: 'false' | 'true' | 'all',
      page: PaginationQuery,
    ) {
      const rows = await prisma.project.findMany({
        where: {
          workspaceId: membership.workspaceId,
          ...(archived === 'false' && { archivedAt: null }),
          ...(archived === 'true' && { archivedAt: { not: null } }),
        },
        include: projectInclude(membership.userId),
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...pageArgs(page),
      });
      const { items, nextCursor } = toPage(rows, page.limit);
      const counts = await taskCounts(
        prisma,
        items.map((p) => p.id),
      );
      return {
        items: items.map((row) => toItem(row, counts.get(row.id) ?? emptyCounts())),
        nextCursor,
      };
    },

    async get(membership: WorkspaceMembership, projectId: string): Promise<ProjectItem> {
      return single(await loadRow(membership, projectId));
    },

    async create(
      membership: WorkspaceMembership,
      input: Required<Pick<CreateProjectInput, 'key' | 'name' | 'status'>> & {
        description?: string | null | undefined;
        startDate?: string | null | undefined;
        targetDate?: string | null | undefined;
        memberIds: string[];
      },
    ): Promise<ProjectItem> {
      const { workspaceId, userId } = membership;
      await assertWorkspaceMembers(prisma, workspaceId, input.memberIds, 'body.memberIds');
      const memberIds = [...new Set([userId, ...input.memberIds])];
      try {
        return await prisma.$transaction(async (tx) => {
          const project = await tx.project.create({
            data: {
              workspaceId,
              key: input.key,
              name: input.name,
              description: input.description ?? null,
              status: input.status,
              startDate: input.startDate ? parseDateOnly(input.startDate) : null,
              targetDate: input.targetDate ? parseDateOnly(input.targetDate) : null,
              createdById: userId,
              members: { create: memberIds.map((id) => ({ userId: id })) },
            },
            include: projectInclude(userId),
          });
          await tx.activity.create({
            data: {
              workspaceId,
              projectId: project.id,
              actorId: userId,
              type: 'PROJECT_CREATED',
              data: { name: project.name, key: project.key },
            },
          });
          return single(project, tx);
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw conflict(`The key ${input.key} is already used by another project.`);
        }
        throw error;
      }
    },

    async update(
      membership: WorkspaceMembership,
      projectId: string,
      input: UpdateProjectData,
    ): Promise<ProjectItem> {
      const row = await loadRow(membership, projectId);
      assertCanEdit(membership, row);
      if (row.archivedAt) throw archivedProject();

      const before = {
        name: row.name,
        description: row.description,
        status: row.status,
        startDate: formatNullableDate(row.startDate),
        targetDate: formatNullableDate(row.targetDate),
      };
      const after = { ...before, ...stripUndefined(input) };
      if (after.startDate && after.targetDate && after.targetDate < after.startDate) {
        throw new ValidationError([
          { path: 'body.targetDate', message: 'Target date must not be before the start date.' },
        ]);
      }
      const changes = diffFields(before, stripUndefined(input), ['description']);
      if (Object.keys(changes).length === 0) return single(row);

      return prisma.$transaction(async (tx) => {
        const updated = await tx.project.update({
          where: { id: row.id },
          data: {
            ...(input.name !== undefined && { name: input.name }),
            ...(input.description !== undefined && { description: input.description }),
            ...(input.status !== undefined && { status: input.status }),
            ...(input.startDate !== undefined && {
              startDate: input.startDate ? parseDateOnly(input.startDate) : null,
            }),
            ...(input.targetDate !== undefined && {
              targetDate: input.targetDate ? parseDateOnly(input.targetDate) : null,
            }),
          },
          include: projectInclude(membership.userId),
        });
        await tx.activity.create({
          data: {
            workspaceId: membership.workspaceId,
            projectId: row.id,
            actorId: membership.userId,
            type: 'PROJECT_UPDATED',
            data: { changes: changes },
          },
        });
        return single(updated, tx);
      });
    },

    /** Archiving hides the project from default lists and makes it read-only. */
    async setArchived(
      membership: WorkspaceMembership,
      projectId: string,
      archived: boolean,
    ): Promise<ProjectItem> {
      const row = await loadRow(membership, projectId);
      if (Boolean(row.archivedAt) === archived) return single(row);
      return prisma.$transaction(async (tx) => {
        const updated = await tx.project.update({
          where: { id: row.id },
          data: { archivedAt: archived ? new Date() : null },
          include: projectInclude(membership.userId),
        });
        await tx.activity.create({
          data: {
            workspaceId: membership.workspaceId,
            projectId: row.id,
            actorId: membership.userId,
            type: archived ? 'PROJECT_ARCHIVED' : 'PROJECT_UNARCHIVED',
            data: { name: row.name },
          },
        });
        return single(updated, tx);
      });
    },

    async listMembers(membership: WorkspaceMembership, projectId: string, page: PaginationQuery) {
      await loadRow(membership, projectId);
      const rows = await prisma.projectMember.findMany({
        where: { projectId },
        include: { user: { select: { ...userRefSelect, email: true } } },
        orderBy: { id: 'asc' },
        ...pageArgs(page),
      });
      // The cursor is the membership row id; items expose the user.
      const { items, nextCursor } = toPage(rows, page.limit);
      return {
        items: items.map((m): ProjectMemberItem => ({
          ...toUserRef(m.user),
          email: m.user.email,
          addedAt: m.createdAt.toISOString(),
        })),
        nextCursor,
      };
    },

    async addMember(membership: WorkspaceMembership, projectId: string, userId: string) {
      const row = await loadRow(membership, projectId);
      assertCanEdit(membership, row);
      if (row.archivedAt) throw archivedProject();
      const inWorkspace = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: membership.workspaceId, userId } },
        select: { id: true },
      });
      if (!inWorkspace) throw badRequest('That user is not a member of this workspace.');
      await prisma.projectMember.upsert({
        where: { projectId_userId: { projectId, userId } },
        create: { projectId, userId },
        update: {},
      });
    },

    /** Admins and project members manage the team; anyone may leave it. */
    async removeMember(membership: WorkspaceMembership, projectId: string, userId: string) {
      const row = await loadRow(membership, projectId);
      if (userId !== membership.userId) assertCanEdit(membership, row);
      const { count } = await prisma.projectMember.deleteMany({ where: { projectId, userId } });
      if (count === 0) throw notFound('Project member');
    },
  };
}

export type ProjectService = ReturnType<typeof createProjectService>;

/**
 * Project operations plus a `project.changed` event after every successful
 * write, so open boards and project lists refresh. The payload carries only
 * the id: project items contain per-viewer fields such as `isMember`.
 */
export function createProjectService(deps: { prisma: PrismaClient; realtime: RealtimeHub }) {
  const core = createProjectCore(deps);
  const changed = (membership: WorkspaceMembership, projectId: string) =>
    deps.realtime.toWorkspace(membership.workspaceId, 'project.changed', {
      workspaceId: membership.workspaceId,
      actorId: membership.userId,
      projectId,
    });
  return {
    ...core,
    async create(...args: Parameters<typeof core.create>) {
      const project = await core.create(...args);
      changed(args[0], project.id);
      return project;
    },
    async update(...args: Parameters<typeof core.update>) {
      const project = await core.update(...args);
      changed(args[0], project.id);
      return project;
    },
    async setArchived(...args: Parameters<typeof core.setArchived>) {
      const project = await core.setArchived(...args);
      changed(args[0], project.id);
      return project;
    },
    async addMember(...args: Parameters<typeof core.addMember>) {
      await core.addMember(...args);
      changed(args[0], args[1]);
    },
    async removeMember(...args: Parameters<typeof core.removeMember>) {
      await core.removeMember(...args);
      changed(args[0], args[1]);
    },
  };
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}
