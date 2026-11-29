import type { Priority, ProjectStatus, TaskStatus } from '@devflow/shared';

export const STATUS_LABELS: Record<TaskStatus, string> = {
  BACKLOG: 'Backlog',
  TODO: 'To do',
  IN_PROGRESS: 'In progress',
  IN_REVIEW: 'In review',
  DONE: 'Done',
};

/** Small colour dot per column. */
export const STATUS_DOT: Record<TaskStatus, string> = {
  BACKLOG: 'bg-neutral-400',
  TODO: 'bg-sky-500',
  IN_PROGRESS: 'bg-amber-500',
  IN_REVIEW: 'bg-violet-500',
  DONE: 'bg-emerald-500',
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  NONE: 'No priority',
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  URGENT: 'Urgent',
};

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  PLANNED: 'Planned',
  ACTIVE: 'Active',
  ON_HOLD: 'On hold',
  COMPLETED: 'Completed',
};

/** Today's date as the API defines it: the UTC calendar day. */
export function todayUtc(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function isOverdue(dueDate: string | null, status: TaskStatus, today = todayUtc()) {
  return dueDate !== null && status !== 'DONE' && dueDate < today;
}

const shortDate = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const longDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

/** "Today", "Tomorrow", "Yesterday", or "Mar 4" for calendar dates (YYYY-MM-DD). */
export function formatDue(dueDate: string, today = todayUtc()): string {
  const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
  const diff = day(dueDate) - day(today);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return shortDate.format(new Date(`${dueDate}T00:00:00Z`));
}

export function formatDate(iso: string): string {
  return longDate.format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso));
}
