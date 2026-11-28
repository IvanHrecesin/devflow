import type {
  LabelRef,
  Priority,
  TaskDetail,
  TaskItem,
  TaskStatus,
  taskListQuerySchema,
} from '@devflow/shared';
import type { z } from 'zod';
import { formatNullableDate, parseDateOnly, todayUtc } from '../../lib/dates.js';
import { badRequest, conflict, forbidden, notFound, ValidationError } from '../../lib/errors.js';
import { pageArgs, toPage, type PaginationQuery } from '../../lib/pagination.js';
import type { Logger } from '../../lib/logger.js';
import type { Prisma, PrismaClient } from '../../lib/prisma.js';
import { toUserRef, userRefSelect, type Tx } from '../../lib/selects.js';
import { diffFields } from '../activity/activity.service.js';
import { notify } from '../notifications/notify.js';
import { archivedProject } from '../projects/projects.service.js';
import type { RealtimeHub } from '../../realtime/hub.js';
import { afterCommit, type Outbox } from '../../realtime/outbox.js';
import type { FileStorage } from '../../storage/file-storage.js';
import { canDeleteTask } from '../workspaces/permissions.js';
import type { WorkspaceMembership } from '../workspaces/workspace-access.js';
import { evenlySpacedKeys, keyBetween, needsRebalance } from './ordering.js';

type Db = PrismaClient | Tx;
type ParsedListQuery = z.output<typeof taskListQuerySchema>;

// ─── Mapping ────────────────────────────────────────────────────────────────

export const taskInclude = {
  project: { select: { id: true, key: true, name: true, archivedAt: true } },
  assignee: { select: userRefSelect },
  reporter: { select: userRefSelect },
  labels: {
    select: { label: { select: { id: true, name: true, color: true } } },
    orderBy: { label: { name: 'asc' } },
  },
  _count: { select: { comments: true } },
} as const satisfies Prisma.TaskInclude;

export type TaskRow = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

export function toItem(row: TaskRow): TaskItem {
  return {
    id: row.id,
    key: `${row.project.key}-${row.number}`,
    number: row.number,
    projectId: row.projectId,
    title: row.title,
    status: row.status,
    priority: row.priority,
    position: row.position,
    assignee: row.assignee ? toUserRef(row.assignee) : null,
    reporter: toUserRef(row.reporter),
    dueDate: formatNullableDate(row.dueDate),
    estimate: row.estimate,
    labels: row.labels.map((l) => l.label),
    commentCount: row._count.comments,
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDetail(row: TaskRow): TaskDetail {
  return {
    ...toItem(row),
    description: row.description,
    project: {
      id: row.project.id,
      key: row.project.key,
      name: row.project.name,
      archived: row.project.archivedAt !== null,
    },
  };
}

// ─── Locking and ordering ───────────────────────────────────────────────────

/**
 * Locks the project row for the rest of the transaction. Every write that
 * assigns a task number or a board position takes this lock first, so those
 * writes are serialised per project and always see committed neighbours.
 */
async function lockProject(tx: Tx, workspaceId: string, projectId: string) {
  const rows = await tx.$queryRaw<{ key: string; archivedAt: Date | null }[]>`
    SELECT "key", "archivedAt" FROM "Project"
    WHERE "id" = ${projectId}::uuid AND "workspaceId" = ${workspaceId}::uuid
    FOR UPDATE`;
  const project = rows[0];
  if (!project) throw notFound('Project');
  if (project.archivedAt) throw archivedProject();
  return project;
}

interface Anchor {
  /** Place directly after this task; null = top of the column. */
  afterTaskId?: string | null | undefined;
  /** Place directly before this task; null = bottom. Used if afterTaskId is absent. */
  beforeTaskId?: string | null | undefined;
}

const boardChanged = () => conflict('The board has changed. Refresh and try again.');

async function neighbours(
  tx: Tx,
  projectId: string,
  status: TaskStatus,
  selfId: string | undefined,
  anchor: Anchor,
): Promise<[string | null, string | null]> {
  const column = { projectId, status, ...(selfId && { id: { not: selfId } }) };
  const positionOf = async (id: string) => {
    if (id === selfId) throw badRequest('A task cannot be placed next to itself.');
    const task = await tx.task.findFirst({
      where: { id, projectId, status },
      select: { position: true },
    });
    if (!task) throw boardChanged(); // the anchor moved or was deleted meanwhile
    return task.position;
  };
  const first = async (where: Prisma.TaskWhereInput, order: 'asc' | 'desc') =>
    (await tx.task.findFirst({ where, orderBy: { position: order }, select: { position: true } }))
      ?.position ?? null;

  // The successor/predecessor is always re-read here, never taken from the
  // client, so two moves into the same gap get distinct keys.
  if (anchor.afterTaskId !== undefined) {
    const before = anchor.afterTaskId === null ? null : await positionOf(anchor.afterTaskId);
    const after = await first(
      before === null ? column : { ...column, position: { gt: before } },
      'asc',
    );
    return [before, after];
  }
  if (anchor.beforeTaskId) {
    const after = await positionOf(anchor.beforeTaskId);
    return [await first({ ...column, position: { lt: after } }, 'desc'), after];
  }
  return [await first(column, 'desc'), null];
}

/** Re-spaces a column with short keys, keeping its order. Rare; see MAX_POSITION_LENGTH. */
async function rebalanceColumn(
  tx: Tx,
  projectId: string,
  status: TaskStatus,
  selfId: string | undefined,
) {
  const rows = await tx.task.findMany({
    where: { projectId, status },
    orderBy: { position: 'asc' },
    select: { id: true },
  });
  const ids = rows.map((r) => r.id);
  // Park every row on a unique temporary key first ('~' sorts after all
  // fractional-index characters), so the final keys cannot collide mid-way.
  await tx.$executeRaw`
    UPDATE "Task" SET "position" = '~' || "id"::text WHERE "id" = ANY(${ids}::uuid[])`;
  const others = ids.filter((id) => id !== selfId);
  const keys = evenlySpacedKeys(others.length);
  for (const [i, id] of others.entries()) {
    await tx.task.update({ where: { id }, data: { position: keys[i] ?? '' } });
  }
}

async function positionFor(
  tx: Tx,
  projectId: string,
  status: TaskStatus,
  selfId: string | undefined,
  anchor: Anchor,
): Promise<string> {
  const key = keyBetween(...(await neighbours(tx, projectId, status, selfId, anchor)));
  if (!needsRebalance(key)) return key;
  await rebalanceColumn(tx, projectId, status, selfId);
  return keyBetween(...(await neighbours(tx, projectId, status, selfId, anchor)));
}

function completedAtFor(from: TaskStatus | null, to: TaskStatus, current: Date | null) {
  if (to !== 'DONE') return null;
  return from === 'DONE' ? current : new Date();
}

// ─── Input checks ───────────────────────────────────────────────────────────

async function resolveAssignee(db: Db, workspaceId: string, assigneeId: string | null | undefined) {
  if (!assigneeId) return null;
  const member = await db.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: assigneeId } },
    select: { user: { select: { id: true, name: true } } },
  });
  if (!member) {
    throw new ValidationError([
      { path: 'body.assigneeId', message: 'Must be a member of this workspace.' },
    ]);
  }
  return member.user;
}

async function resolveLabels(db: Db, workspaceId: string, labelIds: string[]): Promise<LabelRef[]> {
  const unique = [...new Set(labelIds)];
  if (unique.length === 0) return [];
  const labels = await db.label.findMany({
    where: { workspaceId, id: { in: unique } },
    select: { id: true, name: true, color: true },
    orderBy: { name: 'asc' },
  });
  if (labels.length !== unique.length) {
    throw new ValidationError([
      { path: 'body.labelIds', message: 'Every label must belong to this workspace.' },
    ]);
  }
  return labels;
}

// ─── Search ─────────────────────────────────────────────────────────────────

const TASK_KEY_PATTERN = /^([A-Za-z][A-Za-z0-9]{1,5})-(\d{1,9})$/;

export function buildTaskWhere(
  workspaceId: string,
  userId: string,
  query: ParsedListQuery,
  today = todayUtc(),
): Prisma.TaskWhereInput {
  const and: Prisma.TaskWhereInput[] = [];

  if (query.q) {
    const byKey = TASK_KEY_PATTERN.exec(query.q);
    and.push({
      OR: [
        { title: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
        ...(byKey?.[1] && byKey[2]
          ? [{ number: Number(byKey[2]), project: { key: byKey[1].toUpperCase() } }]
          : []),
      ],
    });
  }
  if (query.projectId) and.push({ projectId: { in: query.projectId } });
  if (query.status) and.push({ status: { in: query.status } });
  if (query.priority) and.push({ priority: { in: query.priority } });
  if (query.labelId) and.push({ labels: { some: { labelId: { in: query.labelId } } } });
  if (query.assignee) {
    const ids = query.assignee.map((a) => (a === 'me' ? userId : a)).filter((a) => a !== 'none');
    and.push({
      OR: [
        ...(ids.length > 0 ? [{ assigneeId: { in: ids } }] : []),
        ...(query.assignee.includes('none') ? [{ assigneeId: null }] : []),
      ],
    });
  }
  if (query.dueFrom) and.push({ dueDate: { gte: parseDateOnly(query.dueFrom) } });
  if (query.dueTo) and.push({ dueDate: { lte: parseDateOnly(query.dueTo) } });
  if (query.overdue === true) and.push({ dueDate: { lt: today }, status: { not: 'DONE' } });
  if (query.overdue === false) {
    and.push({ OR: [{ dueDate: null }, { dueDate: { gte: today } }, { status: 'DONE' }] });
  }
  if (!query.includeArchived) and.push({ project: { archivedAt: null } });

  return { workspaceId, AND: and };
}

/** Every sort ends with id, so the order is total and cursors are stable. */
export function taskOrderBy(sort: ParsedListQuery['sort']): Prisma.TaskOrderByWithRelationInput[] {
  switch (sort) {
    case 'position':
      return [{ projectId: 'asc' }, { status: 'asc' }, { position: 'asc' }, { id: 'asc' }];
    case 'updated':
      return [{ updatedAt: 'desc' }, { id: 'desc' }];
    case 'due':
      return [{ dueDate: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }];
    case 'priority':
      return [{ priority: 'desc' }, { id: 'asc' }];
    case 'newest':
      return [{ id: 'desc' }];
  }
}

// ─── Service ────────────────────────────────────────────────────────────────

export interface CreateTaskData {
  projectId: string;
  title: string;
  description?: string | null | undefined;
  status: TaskStatus;
  priority: Priority;
  assigneeId?: string | null | undefined;
  dueDate?: string | null | undefined;
  estimate?: number | null | undefined;
  labelIds: string[];
}

export type UpdateTaskData = Partial<Omit<CreateTaskData, 'projectId' | 'labelIds'>> & {
  labelIds?: string[] | undefined;
};

export interface TaskServiceDeps {
  prisma: PrismaClient;
  realtime: RealtimeHub;
  storage: FileStorage;
  logger: Logger;
}

export type TaskService = ReturnType<typeof createTaskService>;

export function createTaskService({ prisma, realtime, storage, logger }: TaskServiceDeps) {
  const onSideEffectError = (err: unknown) =>
    logger.error({ err }, 'Post-commit step failed after a task change');
  const committed = <T>(work: (outbox: Outbox) => Promise<T>) =>
    afterCommit(realtime, onSideEffectError, work);

  async function load(db: Db, workspaceId: string, taskId: string): Promise<TaskRow> {
    const row = await db.task.findFirst({
      where: { id: taskId, workspaceId },
      include: taskInclude,
    });
    if (!row) throw notFound('Task');
    return row;
  }

  async function notifyStatusChange(
    tx: Tx,
    outbox: Outbox,
    membership: WorkspaceMembership,
    row: TaskRow,
    to: TaskStatus,
  ) {
    outbox.notifications(
      await notify(tx, {
        type: 'TASK_STATUS_CHANGED',
        workspaceId: membership.workspaceId,
        actorId: membership.userId,
        recipients: [row.assigneeId, row.reporterId],
        taskId: row.id,
        data: { key: `${row.project.key}-${row.number}`, title: row.title, from: row.status, to },
      }),
    );
  }

  function announce(
    outbox: Outbox,
    membership: WorkspaceMembership,
    task: TaskDetail,
    created = false,
  ) {
    outbox.toWorkspace(membership.workspaceId, created ? 'task.created' : 'task.updated', {
      workspaceId: membership.workspaceId,
      actorId: membership.userId,
      task,
    });
  }

  return {
    async list(membership: WorkspaceMembership, query: ParsedListQuery, page: PaginationQuery) {
      const rows = await prisma.task.findMany({
        where: buildTaskWhere(membership.workspaceId, membership.userId, query),
        include: taskInclude,
        orderBy: taskOrderBy(query.sort),
        ...pageArgs(page),
      });
      const { items, nextCursor } = toPage(rows, page.limit);
      return { items: items.map(toItem), nextCursor };
    },

    async get(membership: WorkspaceMembership, taskId: string): Promise<TaskDetail> {
      return toDetail(await load(prisma, membership.workspaceId, taskId));
    },

    async create(membership: WorkspaceMembership, input: CreateTaskData): Promise<TaskDetail> {
      const { workspaceId, userId } = membership;
      const assignee = await resolveAssignee(prisma, workspaceId, input.assigneeId);
      const labels = await resolveLabels(prisma, workspaceId, input.labelIds);

      return committed((outbox) =>
        prisma.$transaction(async (tx) => {
          const project = await lockProject(tx, workspaceId, input.projectId);
          const { taskCounter: number } = await tx.project.update({
            where: { id: input.projectId },
            data: { taskCounter: { increment: 1 } },
            select: { taskCounter: true },
          });
          const position = await positionFor(tx, input.projectId, input.status, undefined, {});
          const task = await tx.task.create({
            data: {
              workspaceId,
              projectId: input.projectId,
              number,
              title: input.title,
              description: input.description ?? null,
              status: input.status,
              priority: input.priority,
              position,
              assigneeId: assignee?.id ?? null,
              reporterId: userId,
              dueDate: input.dueDate ? parseDateOnly(input.dueDate) : null,
              estimate: input.estimate ?? null,
              completedAt: completedAtFor(null, input.status, null),
              labels: { create: labels.map((l) => ({ labelId: l.id })) },
            },
            include: taskInclude,
          });
          const key = `${project.key}-${number}`;
          await tx.activity.create({
            data: {
              workspaceId,
              projectId: input.projectId,
              taskId: task.id,
              actorId: userId,
              type: 'TASK_CREATED',
              data: { key, title: task.title },
            },
          });
          outbox.notifications(
            await notify(tx, {
              type: 'TASK_ASSIGNED',
              workspaceId,
              actorId: userId,
              recipients: [task.assigneeId],
              taskId: task.id,
              data: { key, title: task.title },
            }),
          );
          const detail = toDetail(task);
          announce(outbox, membership, detail, true);
          return detail;
        }),
      );
    },

    async update(
      membership: WorkspaceMembership,
      taskId: string,
      input: UpdateTaskData,
    ): Promise<TaskDetail> {
      const { workspaceId, userId } = membership;
      const current = await load(prisma, workspaceId, taskId);
      const assignee =
        input.assigneeId === undefined
          ? undefined
          : await resolveAssignee(prisma, workspaceId, input.assigneeId);
      const labels =
        input.labelIds === undefined
          ? undefined
          : await resolveLabels(prisma, workspaceId, input.labelIds);

      return committed((outbox) =>
        prisma.$transaction(async (tx) => {
          await lockProject(tx, workspaceId, current.projectId);
          const row = await load(tx, workspaceId, taskId); // fresh, under the lock

          const statusChanged = input.status !== undefined && input.status !== row.status;
          const before = {
            title: row.title,
            description: row.description,
            priority: row.priority,
            assignee: row.assignee ? { id: row.assignee.id, name: row.assignee.name } : null,
            dueDate: formatNullableDate(row.dueDate),
            estimate: row.estimate,
            labels: row.labels.map((l) => l.label.name),
          };
          const changes = diffFields(
            before,
            {
              title: input.title,
              description: input.description,
              priority: input.priority,
              assignee,
              dueDate: input.dueDate,
              estimate: input.estimate,
              labels: labels?.map((l) => l.name),
            },
            ['description'],
          );
          if (!statusChanged && Object.keys(changes).length === 0) return toDetail(row);

          if (labels !== undefined && 'labels' in changes) {
            await tx.taskLabel.deleteMany({ where: { taskId } });
            await tx.taskLabel.createMany({
              data: labels.map((l) => ({ taskId, labelId: l.id })),
            });
          }
          const newStatus = input.status ?? row.status;
          const updated = await tx.task.update({
            where: { id: taskId },
            data: {
              ...(input.title !== undefined && { title: input.title }),
              ...(input.description !== undefined && { description: input.description }),
              ...(input.priority !== undefined && { priority: input.priority }),
              ...(assignee !== undefined && { assigneeId: assignee?.id ?? null }),
              ...(input.dueDate !== undefined && {
                dueDate: input.dueDate ? parseDateOnly(input.dueDate) : null,
              }),
              ...(input.estimate !== undefined && { estimate: input.estimate }),
              ...(statusChanged && {
                status: newStatus,
                position: await positionFor(tx, row.projectId, newStatus, taskId, {}),
                completedAt: completedAtFor(row.status, newStatus, row.completedAt),
              }),
            },
            include: taskInclude,
          });

          const key = `${row.project.key}-${row.number}`;
          const activity = { workspaceId, projectId: row.projectId, taskId, actorId: userId };
          if (Object.keys(changes).length > 0) {
            await tx.activity.create({
              data: { ...activity, type: 'TASK_UPDATED', data: { key, changes } },
            });
          }
          if (statusChanged) {
            await tx.activity.create({
              data: {
                ...activity,
                type: 'TASK_MOVED',
                data: { key, from: row.status, to: newStatus },
              },
            });
            await notifyStatusChange(tx, outbox, membership, row, newStatus);
          }
          if ('assignee' in changes && assignee) {
            outbox.notifications(
              await notify(tx, {
                type: 'TASK_ASSIGNED',
                workspaceId,
                actorId: userId,
                recipients: [assignee.id],
                taskId,
                data: { key, title: updated.title },
              }),
            );
          }
          const detail = toDetail(updated);
          announce(outbox, membership, detail);
          return detail;
        }),
      );
    },

    /** Moves a task within or between status columns (drag and drop). */
    async move(
      membership: WorkspaceMembership,
      taskId: string,
      input: { status: TaskStatus } & Anchor,
    ): Promise<TaskDetail> {
      const { workspaceId, userId } = membership;
      const current = await load(prisma, workspaceId, taskId);

      return committed((outbox) =>
        prisma.$transaction(async (tx) => {
          await lockProject(tx, workspaceId, current.projectId);
          const row = await load(tx, workspaceId, taskId);
          const position = await positionFor(tx, row.projectId, input.status, taskId, input);
          const statusChanged = input.status !== row.status;

          const updated = await tx.task.update({
            where: { id: taskId },
            data: {
              status: input.status,
              position,
              completedAt: completedAtFor(row.status, input.status, row.completedAt),
            },
            include: taskInclude,
          });
          // Reordering within a column is not worth a feed entry; changing status is.
          if (statusChanged) {
            await tx.activity.create({
              data: {
                workspaceId,
                projectId: row.projectId,
                taskId,
                actorId: userId,
                type: 'TASK_MOVED',
                data: {
                  key: `${row.project.key}-${row.number}`,
                  from: row.status,
                  to: input.status,
                },
              },
            });
            await notifyStatusChange(tx, outbox, membership, row, input.status);
          }
          const detail = toDetail(updated);
          announce(outbox, membership, detail);
          return detail;
        }),
      );
    },

    async remove(membership: WorkspaceMembership, taskId: string): Promise<void> {
      const { workspaceId, userId } = membership;
      const row = await load(prisma, workspaceId, taskId);
      if (!canDeleteTask(membership.role, row.reporterId === userId)) throw forbidden();

      await committed((outbox) =>
        prisma.$transaction(async (tx) => {
          await lockProject(tx, workspaceId, row.projectId);
          const files = await tx.attachment.findMany({
            where: { taskId },
            select: { storageKey: true },
          });
          // Recorded without taskId: the task is gone, the feed entry stays.
          await tx.activity.create({
            data: {
              workspaceId,
              projectId: row.projectId,
              actorId: userId,
              type: 'TASK_DELETED',
              data: { key: `${row.project.key}-${row.number}`, title: row.title },
            },
          });
          await tx.task.delete({ where: { id: taskId } });
          // Attachment rows cascade with the task; their bytes go after commit.
          for (const file of files) outbox.then(() => storage.delete(file.storageKey));
          outbox.toWorkspace(workspaceId, 'task.deleted', {
            workspaceId,
            actorId: userId,
            taskId,
            projectId: row.projectId,
          });
        }),
      );
    },
  };
}
