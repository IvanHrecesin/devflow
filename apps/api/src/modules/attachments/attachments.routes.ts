import { pipeline } from 'node:stream/promises';
import type { AttachmentItem, AttachmentResponse } from '@devflow/shared';
import { Router } from 'express';
import { z } from 'zod';
import { validateRequest } from '../../lib/validation.js';
import { getMembership } from '../workspaces/workspace-access.js';
import type { AttachmentService } from './attachments.service.js';

const taskParams = z.object({ taskId: z.uuid() });
const attachmentParams = z.object({ attachmentId: z.uuid() });

/** RFC 6266 header with an ASCII fallback and the exact UTF-8 name. */
export function contentDisposition(fileName: string, inline: boolean): string {
  const fallback = fileName.replace(/[^\x20-\x7e]|["\\%]/g, '_');
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

/** Mounted at /api/workspaces/:workspaceId/tasks/:taskId/attachments. */
export function taskAttachmentsRouter(attachments: AttachmentService): Router {
  const router = Router({ mergeParams: true });

  router.get('/', async (req, res) => {
    const { params } = validateRequest(req, { params: taskParams });
    const body: { items: AttachmentItem[] } = {
      items: await attachments.list(getMembership(req), params.taskId),
    };
    res.json(body);
  });

  /** multipart/form-data with one `file` field (the only non-JSON route). */
  router.post('/', async (req, res) => {
    const { params } = validateRequest(req, { params: taskParams });
    const response: AttachmentResponse = {
      attachment: await attachments.upload(getMembership(req), params.taskId, req),
    };
    res.status(201).json(response);
  });

  return router;
}

/** Mounted at /api/workspaces/:workspaceId/attachments. */
export function attachmentsRouter(attachments: AttachmentService): Router {
  const router = Router({ mergeParams: true });

  /**
   * The file itself. Only verified images are served inline; everything else
   * downloads as an opaque attachment, and a sandboxing CSP stops any
   * content from running scripts on the API's origin.
   */
  router.get('/:attachmentId/content', async (req, res) => {
    const { params } = validateRequest(req, { params: attachmentParams });
    const { attachment, stream } = await attachments.content(
      getMembership(req),
      params.attachmentId,
    );
    const inline = attachment.previewable;
    res.setHeader('Content-Type', inline ? attachment.mimeType : 'application/octet-stream');
    res.setHeader('Content-Length', String(attachment.sizeBytes));
    res.setHeader('Content-Disposition', contentDisposition(attachment.fileName, inline));
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    await pipeline(stream, res);
  });

  router.delete('/:attachmentId', async (req, res) => {
    const { params } = validateRequest(req, { params: attachmentParams });
    await attachments.remove(getMembership(req), params.attachmentId);
    res.status(204).end();
  });

  return router;
}
