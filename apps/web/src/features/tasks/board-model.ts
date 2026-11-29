import { TASK_STATUSES, type TaskItem, type TaskStatus } from '@devflow/shared';
import { generateKeyBetween } from 'fractional-indexing';

export type Columns = Record<TaskStatus, TaskItem[]>;

/** Byte-order comparison, matching the database's COLLATE "C" ordering. */
const byPosition = (a: TaskItem, b: TaskItem) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1;

/** Tasks grouped into board columns, each in board order. */
export function toColumns(tasks: readonly TaskItem[]): Columns {
  const columns = Object.fromEntries(TASK_STATUSES.map((s) => [s, [] as TaskItem[]])) as Columns;
  for (const task of tasks) columns[task.status].push(task);
  for (const status of TASK_STATUSES) columns[status].sort(byPosition);
  return columns;
}

/**
 * The board after moving `taskId` into `status` directly after `afterTaskId`
 * (null = top). The new position is computed the same way the server does,
 * so the optimistic board matches what the server will return.
 */
export function applyMove(
  tasks: readonly TaskItem[],
  taskId: string,
  status: TaskStatus,
  afterTaskId: string | null,
): TaskItem[] {
  const moving = tasks.find((t) => t.id === taskId);
  if (!moving) return [...tasks];
  const column = toColumns(tasks.filter((t) => t.id !== taskId))[status];
  const index = afterTaskId === null ? 0 : column.findIndex((t) => t.id === afterTaskId) + 1;
  if (afterTaskId !== null && index === 0) return [...tasks]; // anchor not in column
  const before = column[index - 1]?.position ?? null;
  const after = column[index]?.position ?? null;
  let position: string;
  try {
    position = generateKeyBetween(before, after);
  } catch {
    return [...tasks]; // inconsistent cached keys: skip the preview, the server answer will sync
  }
  const completedAt = status === 'DONE' ? (moving.completedAt ?? new Date().toISOString()) : null;
  return tasks.map((t) => (t.id === taskId ? { ...t, status, position, completedAt } : t));
}

/** Insert or replace a task (e.g. from a server response or a real-time event). */
export function upsertTask(tasks: readonly TaskItem[], task: TaskItem): TaskItem[] {
  const exists = tasks.some((t) => t.id === task.id);
  return exists ? tasks.map((t) => (t.id === task.id ? task : t)) : [...tasks, task];
}

export function removeTask(tasks: readonly TaskItem[], taskId: string): TaskItem[] {
  return tasks.filter((t) => t.id !== taskId);
}

/**
 * Translates a drop at `index` within a column (that no longer contains the
 * moved task) into the API's anchor: the task directly above, or null.
 */
export function anchorFor(column: readonly TaskItem[], index: number): string | null {
  return index <= 0 ? null : (column[index - 1]?.id ?? null);
}

/** Droppable id of a whole column (task ids are used for the cards). */
export const columnId = (status: TaskStatus) => `column:${status}`;

export function statusFromColumnId(id: string): TaskStatus | null {
  if (!id.startsWith('column:')) return null;
  const status = id.slice('column:'.length);
  return (TASK_STATUSES as readonly string[]).includes(status) ? (status as TaskStatus) : null;
}
