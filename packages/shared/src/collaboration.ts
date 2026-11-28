import { z } from 'zod';
import { queryBoolean, type UserRef } from './common.js';
import type { TaskItem } from './tasks.js';

// ─── Comments ───────────────────────────────────────────────────────────────

export const commentInputSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Write something first.')
    .max(10_000, 'Use at most 10000 characters.'),
});
export type CommentInput = z.input<typeof commentInputSchema>;

export interface CommentItem {
  id: string;
  taskId: string;
  body: string;
  author: UserRef;
  createdAt: string;
  /** Set once the author edits the comment. */
  editedAt: string | null;
}

export interface CommentResponse {
  comment: CommentItem;
}

// ─── Notifications ──────────────────────────────────────────────────────────

export const NOTIFICATION_TYPES = [
  'TASK_ASSIGNED',
  'TASK_COMMENTED',
  'TASK_STATUS_CHANGED',
  'INVITATION_ACCEPTED',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const notificationListQuerySchema = z.object({
  workspaceId: z.uuid().optional(),
  unread: queryBoolean.optional(),
});

export const unreadCountQuerySchema = z.object({ workspaceId: z.uuid().optional() });

export const markAllReadInputSchema = z.object({ workspaceId: z.uuid().optional() });

export interface NotificationItem {
  id: string;
  type: NotificationType;
  workspaceId: string;
  actor: UserRef | null;
  task: { id: string; key: string; title: string } | null;
  /** Type-specific details, e.g. `{ from, to }` for status changes. */
  data: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export interface UnreadCountResponse {
  count: number;
}

// ─── Attachments ────────────────────────────────────────────────────────────

export interface AttachmentItem {
  id: string;
  taskId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: UserRef;
  createdAt: string;
  /** True for verified PNG/JPEG/GIF/WebP images, which may be shown inline. */
  previewable: boolean;
}

export interface AttachmentResponse {
  attachment: AttachmentItem;
}

// ─── Real-time events (Socket.IO) ───────────────────────────────────────────

interface WorkspaceEvent {
  workspaceId: string;
  /** Who caused it, so a client can ignore echoes of its own changes. */
  actorId: string;
}

/** Events the server pushes. Workspace events reach subscribed members only. */
export interface ServerToClientEvents {
  'task.created': (event: WorkspaceEvent & { task: TaskItem }) => void;
  'task.updated': (event: WorkspaceEvent & { task: TaskItem }) => void;
  'task.deleted': (event: WorkspaceEvent & { taskId: string; projectId: string }) => void;
  'project.changed': (event: WorkspaceEvent & { projectId: string }) => void;
  'comment.created': (event: WorkspaceEvent & { comment: CommentItem }) => void;
  'comment.updated': (event: WorkspaceEvent & { comment: CommentItem }) => void;
  'comment.deleted': (event: WorkspaceEvent & { taskId: string; commentId: string }) => void;
  'attachment.created': (event: WorkspaceEvent & { attachment: AttachmentItem }) => void;
  'attachment.deleted': (event: WorkspaceEvent & { taskId: string; attachmentId: string }) => void;
  /** Sent to the recipient only. Refetch the list or the unread count. */
  'notification.created': (event: { workspaceId: string; notificationId: string }) => void;
  /** You were removed, or the workspace was deleted: drop its data. */
  'workspace.access-revoked': (event: { workspaceId: string }) => void;
  /** The access token expired; reconnect with a fresh one. */
  'session.expired': () => void;
}

export type SubscribeAck =
  { ok: true } | { ok: false; error: { code: 'NOT_FOUND' | 'BAD_REQUEST' } };

export interface ClientToServerEvents {
  'workspace:subscribe': (
    input: { workspaceId: string },
    ack: (result: SubscribeAck) => void,
  ) => void;
  'workspace:unsubscribe': (input: { workspaceId: string }) => void;
}

export type ServerEventName = keyof ServerToClientEvents;
export type ServerEventPayload<E extends ServerEventName> = Parameters<ServerToClientEvents[E]>[0];
