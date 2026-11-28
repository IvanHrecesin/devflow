import { z } from 'zod';
import { isoDateSchema, queryBoolean, queryList, type UserRef } from './common.js';
import { prioritySchema, taskStatusSchema, type Priority, type TaskStatus } from './enums.js';
import type { LabelRef } from './labels.js';

const taskFields = {
  title: z.string().trim().min(1, 'Title is required.').max(200, 'Use at most 200 characters.'),
  description: z.string().max(20_000, 'Use at most 20000 characters.').nullable(),
  status: taskStatusSchema,
  priority: prioritySchema,
  assigneeId: z.uuid().nullable(),
  dueDate: isoDateSchema.nullable(),
  estimate: z.number().int().min(0).max(100).nullable(),
  labelIds: z.array(z.uuid()).max(20),
};

export const createTaskInputSchema = z.object({
  projectId: z.uuid(),
  title: taskFields.title,
  description: taskFields.description.optional(),
  status: taskFields.status.default('TODO'),
  priority: taskFields.priority.default('NONE'),
  assigneeId: taskFields.assigneeId.optional(),
  dueDate: taskFields.dueDate.optional(),
  estimate: taskFields.estimate.optional(),
  labelIds: taskFields.labelIds.default([]),
});
export type CreateTaskInput = z.input<typeof createTaskInputSchema>;

/** Changing `status` here appends the task to the end of the new column. */
export const updateTaskInputSchema = z
  .object({
    title: taskFields.title.optional(),
    description: taskFields.description.optional(),
    status: taskFields.status.optional(),
    priority: taskFields.priority.optional(),
    assigneeId: taskFields.assigneeId.optional(),
    dueDate: taskFields.dueDate.optional(),
    estimate: taskFields.estimate.optional(),
    /** Replaces the task's labels. */
    labelIds: taskFields.labelIds.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update.');
export type UpdateTaskInput = z.input<typeof updateTaskInputSchema>;

/**
 * Places a task in `status` directly after `afterTaskId` (null = top of the
 * column). If omitted, `beforeTaskId` is used instead (null = bottom). With
 * neither, the task goes to the bottom. Neighbours are re-read on the server,
 * so a stale client view cannot produce duplicate positions.
 */
export const moveTaskInputSchema = z.object({
  status: taskStatusSchema,
  afterTaskId: z.uuid().nullable().optional(),
  beforeTaskId: z.uuid().nullable().optional(),
});
export type MoveTaskInput = z.input<typeof moveTaskInputSchema>;

export const TASK_SORTS = ['position', 'newest', 'updated', 'due', 'priority'] as const;
export type TaskSort = (typeof TASK_SORTS)[number];

export const taskListQuerySchema = z
  .object({
    /** Matches title or description (case-insensitive), or an id like WEB-12. */
    q: z.string().trim().min(1).max(200).optional(),
    projectId: queryList(z.uuid()),
    status: queryList(taskStatusSchema),
    priority: queryList(prioritySchema),
    /** User ids, or `none` for unassigned and `me` for the caller. */
    assignee: queryList(z.union([z.uuid(), z.enum(['none', 'me'])])),
    labelId: queryList(z.uuid()),
    dueFrom: isoDateSchema.optional(),
    dueTo: isoDateSchema.optional(),
    overdue: queryBoolean.optional(),
    /** Tasks of archived projects are hidden unless asked for. */
    includeArchived: queryBoolean.optional(),
    sort: z.enum(TASK_SORTS).default('newest'),
  })
  .refine((v) => !v.dueFrom || !v.dueTo || v.dueTo >= v.dueFrom, {
    message: 'dueTo must not be before dueFrom.',
    path: ['dueTo'],
  });
export type TaskListQuery = z.input<typeof taskListQuerySchema>;

export interface TaskItem {
  id: string;
  /** Human id, e.g. "WEB-12". */
  key: string;
  number: number;
  projectId: string;
  title: string;
  status: TaskStatus;
  priority: Priority;
  /** Opaque ordering key within the status column. */
  position: string;
  assignee: UserRef | null;
  reporter: UserRef;
  dueDate: string | null;
  estimate: number | null;
  labels: LabelRef[];
  commentCount: number;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskDetail extends TaskItem {
  description: string | null;
  project: { id: string; key: string; name: string; archived: boolean };
}

export interface TaskResponse {
  task: TaskDetail;
}
