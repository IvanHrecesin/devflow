import type { Prisma } from '../../lib/prisma.js';
import type { Tx } from '../../lib/selects.js';
import type { RealtimeHub } from '../../realtime/hub.js';

type NotificationType = Prisma.NotificationCreateManyInput['type'];

/**
 * Creates one notification per recipient, inside the caller's transaction.
 * The actor never notifies themselves, and duplicates are dropped.
 *
 * Returns the created rows so the caller can push `notification.created`
 * once the transaction has committed.
 */
export async function notify(
  tx: Tx,
  input: {
    type: NotificationType;
    workspaceId: string;
    actorId: string;
    recipients: (string | null | undefined)[];
    taskId?: string;
    data?: Prisma.InputJsonObject;
  },
): Promise<{ id: string; userId: string; workspaceId: string }[]> {
  const userIds = [...new Set(input.recipients)].filter(
    (id): id is string => typeof id === 'string' && id !== input.actorId,
  );
  if (userIds.length === 0) return [];
  return tx.notification.createManyAndReturn({
    data: userIds.map((userId) => ({
      userId,
      type: input.type,
      workspaceId: input.workspaceId,
      actorId: input.actorId,
      taskId: input.taskId ?? null,
      data: input.data ?? {},
    })),
    select: { id: true, userId: true, workspaceId: true },
  });
}

/** Pushes `notification.created` for rows returned by notify(). Call after commit. */
export function announceNotifications(
  realtime: RealtimeHub,
  created: readonly { id: string; userId: string; workspaceId: string }[],
): void {
  for (const n of created) {
    realtime.toUsers([n.userId], 'notification.created', {
      workspaceId: n.workspaceId,
      notificationId: n.id,
    });
  }
}
