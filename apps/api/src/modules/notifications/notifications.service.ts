import type { NotificationItem } from '@devflow/shared';
import { notFound } from '../../lib/errors.js';
import { pageArgs, toPage, type PaginationQuery } from '../../lib/pagination.js';
import type { Prisma, PrismaClient } from '../../lib/prisma.js';
import { toUserRef, userRefSelect } from '../../lib/selects.js';

const notificationInclude = {
  actor: { select: userRefSelect },
  task: { select: { id: true, number: true, title: true, project: { select: { key: true } } } },
} as const;
type NotificationRow = Prisma.NotificationGetPayload<{ include: typeof notificationInclude }>;

function toItem(row: NotificationRow): NotificationItem {
  return {
    id: row.id,
    type: row.type,
    workspaceId: row.workspaceId,
    actor: row.actor ? toUserRef(row.actor) : null,
    task: row.task
      ? {
          id: row.task.id,
          key: `${row.task.project.key}-${row.task.number}`,
          title: row.task.title,
        }
      : null,
    data: (row.data ?? {}) as Record<string, unknown>,
    readAt: row.readAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * The caller's own notifications. Every query filters on userId, so one
 * user can never read or mark another's. Rows for a workspace are deleted
 * when the user is removed from it.
 */
export type NotificationService = ReturnType<typeof createNotificationService>;

export function createNotificationService({ prisma }: { prisma: PrismaClient }) {
  const scope = (userId: string, workspaceId?: string) => ({
    userId,
    ...(workspaceId && { workspaceId }),
  });

  return {
    async list(
      userId: string,
      filter: { workspaceId?: string | undefined; unread?: boolean | undefined },
      page: PaginationQuery,
    ) {
      const rows = await prisma.notification.findMany({
        where: {
          ...scope(userId, filter.workspaceId),
          ...(filter.unread === true && { readAt: null }),
          ...(filter.unread === false && { readAt: { not: null } }),
        },
        include: notificationInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...pageArgs(page),
      });
      const { items, nextCursor } = toPage(rows, page.limit);
      return { items: items.map(toItem), nextCursor };
    },

    unreadCount(userId: string, workspaceId?: string): Promise<number> {
      return prisma.notification.count({ where: { ...scope(userId, workspaceId), readAt: null } });
    },

    async markRead(userId: string, notificationId: string): Promise<NotificationItem> {
      // Idempotent: an already-read notification keeps its original readAt.
      await prisma.notification.updateMany({
        where: { id: notificationId, userId, readAt: null },
        data: { readAt: new Date() },
      });
      const row = await prisma.notification.findFirst({
        where: { id: notificationId, userId },
        include: notificationInclude,
      });
      if (!row) throw notFound('Notification');
      return toItem(row);
    },

    async markAllRead(userId: string, workspaceId?: string): Promise<number> {
      const { count } = await prisma.notification.updateMany({
        where: { ...scope(userId, workspaceId), readAt: null },
        data: { readAt: new Date() },
      });
      return count;
    },
  };
}
