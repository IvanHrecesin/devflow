import type { Prisma } from '../../lib/prisma.js';
import type { Tx } from '../../lib/selects.js';

type NotificationType = Prisma.NotificationCreateManyInput['type'];

/**
 * Creates one notification per recipient, inside the caller's transaction.
 * The actor never notifies themselves, and duplicates are dropped.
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
): Promise<void> {
  const userIds = [...new Set(input.recipients)].filter(
    (id): id is string => typeof id === 'string' && id !== input.actorId,
  );
  if (userIds.length === 0) return;
  await tx.notification.createMany({
    data: userIds.map((userId) => ({
      userId,
      type: input.type,
      workspaceId: input.workspaceId,
      actorId: input.actorId,
      taskId: input.taskId ?? null,
      data: input.data ?? {},
    })),
  });
}
