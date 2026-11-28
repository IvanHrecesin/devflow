import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { AttachmentItem } from '@devflow/shared';
import type { Request } from 'express';
import type { Env } from '../../config/env.js';
import { conflict, forbidden, notFound } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';
import type { Prisma, PrismaClient } from '../../lib/prisma.js';
import { toUserRef, userRefSelect } from '../../lib/selects.js';
import type { RealtimeHub } from '../../realtime/hub.js';
import { storageKey, StorageNotFoundError, type FileStorage } from '../../storage/file-storage.js';
import { archivedProject } from '../projects/projects.service.js';
import { hasRoleAtLeast } from '../workspaces/permissions.js';
import type { WorkspaceMembership } from '../workspaces/workspace-access.js';
import { isPreviewable, receiveUpload } from './upload.js';

/** Keeps per-task lists small enough to return unpaginated. */
export const MAX_ATTACHMENTS_PER_TASK = 50;

const attachmentInclude = { uploadedBy: { select: userRefSelect } } as const;
type AttachmentRow = Prisma.AttachmentGetPayload<{ include: typeof attachmentInclude }>;

function toItem(row: AttachmentRow): AttachmentItem {
  return {
    id: row.id,
    taskId: row.taskId,
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    uploadedBy: toUserRef(row.uploadedBy),
    createdAt: row.createdAt.toISOString(),
    previewable: isPreviewable(row.mimeType),
  };
}

interface Deps {
  prisma: PrismaClient;
  env: Env;
  storage: FileStorage;
  realtime: RealtimeHub;
  logger: Logger;
}

export interface AttachmentContent {
  attachment: AttachmentItem;
  stream: Readable;
}

export type AttachmentService = ReturnType<typeof createAttachmentService>;

export function createAttachmentService({ prisma, env, storage, realtime, logger }: Deps) {
  const discard = (key: string) =>
    storage.delete(key).catch((err: unknown) => {
      logger.error({ err, key }, 'Failed to delete a stored file');
    });

  async function loadTask(membership: WorkspaceMembership, taskId: string) {
    const task = await prisma.task.findFirst({
      where: { id: taskId, workspaceId: membership.workspaceId },
      select: {
        id: true,
        number: true,
        projectId: true,
        project: { select: { key: true, archivedAt: true } },
      },
    });
    if (!task) throw notFound('Task');
    return task;
  }

  async function loadAttachment(membership: WorkspaceMembership, attachmentId: string) {
    const row = await prisma.attachment.findFirst({
      where: { id: attachmentId, workspaceId: membership.workspaceId },
      include: {
        ...attachmentInclude,
        task: { select: { project: { select: { archivedAt: true } } } },
      },
    });
    if (!row) throw notFound('Attachment');
    return row;
  }

  return {
    async list(membership: WorkspaceMembership, taskId: string): Promise<AttachmentItem[]> {
      await loadTask(membership, taskId);
      const rows = await prisma.attachment.findMany({
        where: { taskId },
        include: attachmentInclude,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map(toItem);
    },

    /**
     * Streams the file to storage first, then records it. If recording
     * fails, the stored bytes are removed again, so no orphan is left.
     */
    async upload(membership: WorkspaceMembership, taskId: string, req: Request) {
      const { workspaceId, userId } = membership;
      const task = await loadTask(membership, taskId);
      if (task.project.archivedAt) throw archivedProject();
      const existing = await prisma.attachment.count({ where: { taskId } });
      if (existing >= MAX_ATTACHMENTS_PER_TASK) {
        throw conflict(`A task can have at most ${MAX_ATTACHMENTS_PER_TASK} attachments.`);
      }

      const key = storageKey(workspaceId, randomUUID());
      const file = await receiveUpload(req, env.MAX_UPLOAD_BYTES, (stream) =>
        storage.put(key, stream),
      );

      let row: AttachmentRow;
      try {
        row = await prisma.$transaction(async (tx) => {
          const created = await tx.attachment.create({
            data: {
              workspaceId,
              taskId,
              uploadedById: userId,
              fileName: file.fileName,
              mimeType: file.mimeType,
              sizeBytes: file.sizeBytes,
              storageKey: key,
            },
            include: attachmentInclude,
          });
          await tx.activity.create({
            data: {
              workspaceId,
              projectId: task.projectId,
              taskId,
              actorId: userId,
              type: 'ATTACHMENT_ADDED',
              data: { key: `${task.project.key}-${task.number}`, fileName: file.fileName },
            },
          });
          return created;
        });
      } catch (error) {
        await discard(key);
        throw error;
      }

      const attachment = toItem(row);
      realtime.toWorkspace(workspaceId, 'attachment.created', {
        workspaceId,
        actorId: userId,
        attachment,
      });
      return attachment;
    },

    async content(
      membership: WorkspaceMembership,
      attachmentId: string,
    ): Promise<AttachmentContent> {
      const row = await loadAttachment(membership, attachmentId);
      try {
        return { attachment: toItem(row), stream: await storage.get(row.storageKey) };
      } catch (error) {
        if (error instanceof StorageNotFoundError) {
          logger.error({ attachmentId }, 'Attachment row has no stored file');
          throw notFound('File');
        }
        throw error;
      }
    },

    /** The uploader, or an admin. */
    async remove(membership: WorkspaceMembership, attachmentId: string): Promise<void> {
      const row = await loadAttachment(membership, attachmentId);
      const isUploader = row.uploadedById === membership.userId;
      if (!isUploader && !hasRoleAtLeast(membership.role, 'ADMIN')) throw forbidden();
      if (row.task.project.archivedAt) throw archivedProject();
      await prisma.attachment.delete({ where: { id: row.id } });
      await discard(row.storageKey);
      realtime.toWorkspace(membership.workspaceId, 'attachment.deleted', {
        workspaceId: membership.workspaceId,
        actorId: membership.userId,
        taskId: row.taskId,
        attachmentId: row.id,
      });
    },
  };
}
