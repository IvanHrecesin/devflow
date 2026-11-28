import type { CommentItem } from '@devflow/shared';
import { forbidden, notFound } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';
import { pageArgs, toPage, type PaginationQuery } from '../../lib/pagination.js';
import type { Prisma, PrismaClient } from '../../lib/prisma.js';
import { toUserRef, userRefSelect } from '../../lib/selects.js';
import type { RealtimeHub } from '../../realtime/hub.js';
import { afterCommit, type Outbox } from '../../realtime/outbox.js';
import { notify } from '../notifications/notify.js';
import { archivedProject } from '../projects/projects.service.js';
import { hasRoleAtLeast } from '../workspaces/permissions.js';
import type { WorkspaceMembership } from '../workspaces/workspace-access.js';

const commentInclude = { author: { select: userRefSelect } } as const;
type CommentRow = Prisma.CommentGetPayload<{ include: typeof commentInclude }>;

function toItem(row: CommentRow): CommentItem {
  return {
    id: row.id,
    taskId: row.taskId,
    body: row.body,
    author: toUserRef(row.author),
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
  };
}

const EXCERPT_LENGTH = 140;
const excerpt = (body: string) =>
  body.length > EXCERPT_LENGTH ? `${body.slice(0, EXCERPT_LENGTH - 1)}…` : body;

interface Deps {
  prisma: PrismaClient;
  realtime: RealtimeHub;
  logger: Logger;
}

export type CommentService = ReturnType<typeof createCommentService>;

export function createCommentService({ prisma, realtime, logger }: Deps) {
  const committed = <T>(work: (outbox: Outbox) => Promise<T>) =>
    afterCommit(realtime, (err) => logger.error({ err }, 'Post-commit step failed'), work);

  /** The task, scoped to the workspace. Comments follow their project's archived state. */
  async function loadTask(membership: WorkspaceMembership, taskId: string, forWrite: boolean) {
    const task = await prisma.task.findFirst({
      where: { id: taskId, workspaceId: membership.workspaceId },
      select: {
        id: true,
        number: true,
        title: true,
        projectId: true,
        assigneeId: true,
        reporterId: true,
        project: { select: { key: true, archivedAt: true } },
      },
    });
    if (!task) throw notFound('Task');
    if (forWrite && task.project.archivedAt) throw archivedProject();
    return task;
  }

  async function loadComment(membership: WorkspaceMembership, taskId: string, commentId: string) {
    await loadTask(membership, taskId, true);
    const comment = await prisma.comment.findFirst({
      where: { id: commentId, taskId },
      include: commentInclude,
    });
    if (!comment) throw notFound('Comment');
    return comment;
  }

  return {
    /** Oldest first, as a conversation reads. */
    async list(membership: WorkspaceMembership, taskId: string, page: PaginationQuery) {
      await loadTask(membership, taskId, false);
      const rows = await prisma.comment.findMany({
        where: { taskId },
        include: commentInclude,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        ...pageArgs(page),
      });
      const { items, nextCursor } = toPage(rows, page.limit);
      return { items: items.map(toItem), nextCursor };
    },

    async create(membership: WorkspaceMembership, taskId: string, body: string) {
      const { workspaceId, userId } = membership;
      const task = await loadTask(membership, taskId, true);
      const key = `${task.project.key}-${task.number}`;

      return committed((outbox) =>
        prisma.$transaction(async (tx) => {
          const row = await tx.comment.create({
            data: { taskId, authorId: userId, body },
            include: commentInclude,
          });
          await tx.activity.create({
            data: {
              workspaceId,
              projectId: task.projectId,
              taskId,
              actorId: userId,
              type: 'COMMENT_ADDED',
              data: { key, commentId: row.id, excerpt: excerpt(body) },
            },
          });
          outbox.notifications(
            await notify(tx, {
              type: 'TASK_COMMENTED',
              workspaceId,
              actorId: userId,
              recipients: [task.assigneeId, task.reporterId],
              taskId,
              data: { key, title: task.title, commentId: row.id, excerpt: excerpt(body) },
            }),
          );
          const comment = toItem(row);
          outbox.toWorkspace(workspaceId, 'comment.created', {
            workspaceId,
            actorId: userId,
            comment,
          });
          return comment;
        }),
      );
    },

    /** Only the author may edit their words. */
    async update(
      membership: WorkspaceMembership,
      taskId: string,
      commentId: string,
      body: string,
    ): Promise<CommentItem> {
      const existing = await loadComment(membership, taskId, commentId);
      if (existing.authorId !== membership.userId) throw forbidden();
      if (existing.body === body) return toItem(existing);
      const comment = toItem(
        await prisma.comment.update({
          where: { id: commentId },
          data: { body, editedAt: new Date() },
          include: commentInclude,
        }),
      );
      realtime.toWorkspace(membership.workspaceId, 'comment.updated', {
        workspaceId: membership.workspaceId,
        actorId: membership.userId,
        comment,
      });
      return comment;
    },

    /** The author, or an admin moderating. */
    async remove(membership: WorkspaceMembership, taskId: string, commentId: string) {
      const existing = await loadComment(membership, taskId, commentId);
      const isAuthor = existing.authorId === membership.userId;
      if (!isAuthor && !hasRoleAtLeast(membership.role, 'ADMIN')) throw forbidden();
      await prisma.comment.delete({ where: { id: commentId } });
      realtime.toWorkspace(membership.workspaceId, 'comment.deleted', {
        workspaceId: membership.workspaceId,
        actorId: membership.userId,
        taskId,
        commentId,
      });
    },
  };
}
