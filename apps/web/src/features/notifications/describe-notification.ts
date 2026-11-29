import type { NotificationItem, TaskStatus } from '@devflow/shared';
import { STATUS_LABELS } from '../tasks/task-meta';

/** The sentence after the actor's name, e.g. "assigned you WEB-12". */
export function describeNotification(n: NotificationItem): string {
  const data = n.data;
  const key = n.task?.key ?? (typeof data.key === 'string' ? data.key : 'a task');
  switch (n.type) {
    case 'TASK_ASSIGNED':
      return `assigned you ${key}`;
    case 'TASK_COMMENTED':
      return `commented on ${key}`;
    case 'TASK_STATUS_CHANGED': {
      const to = STATUS_LABELS[data.to as TaskStatus] ?? 'a new status';
      return `moved ${key} to ${to}`;
    }
    case 'INVITATION_ACCEPTED':
      return 'accepted your invitation';
  }
}

/** Secondary line: the task title or a comment excerpt. */
export function notificationDetail(n: NotificationItem): string | null {
  if (n.type === 'TASK_COMMENTED' && typeof n.data.excerpt === 'string') return n.data.excerpt;
  return n.task?.title ?? null;
}
