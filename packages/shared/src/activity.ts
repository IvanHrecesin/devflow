import { z } from 'zod';
import type { UserRef } from './common.js';

export const ACTIVITY_TYPES = [
  'PROJECT_CREATED',
  'PROJECT_UPDATED',
  'PROJECT_ARCHIVED',
  'PROJECT_UNARCHIVED',
  'TASK_CREATED',
  'TASK_UPDATED',
  'TASK_MOVED',
  'TASK_DELETED',
  'COMMENT_ADDED',
  'ATTACHMENT_ADDED',
  'MEMBER_JOINED',
  'MEMBER_ROLE_CHANGED',
  'MEMBER_REMOVED',
] as const;
export const activityTypeSchema = z.enum(ACTIVITY_TYPES);
export type ActivityType = z.infer<typeof activityTypeSchema>;

export const activityListQuerySchema = z.object({
  projectId: z.uuid().optional(),
  taskId: z.uuid().optional(),
});

/** A field change recorded by TASK_UPDATED / PROJECT_UPDATED. */
export interface FieldChange {
  from: unknown;
  to: unknown;
}

export interface ActivityItem {
  id: string;
  type: ActivityType;
  actor: UserRef;
  projectId: string | null;
  taskId: string | null;
  /** Type-specific details, e.g. `{ changes: { priority: { from, to } } }`. */
  data: Record<string, unknown>;
  createdAt: string;
}
