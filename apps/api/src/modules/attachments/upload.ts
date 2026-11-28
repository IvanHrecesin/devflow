import { Transform, type Readable } from 'node:stream';
import busboy from 'busboy';
import type { Request } from 'express';
import { AppError, badRequest } from '../../lib/errors.js';

export const PREVIEWABLE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const;
type PreviewableType = (typeof PREVIEWABLE_TYPES)[number];

export const isPreviewable = (mimeType: string): boolean =>
  (PREVIEWABLE_TYPES as readonly string[]).includes(mimeType);

/** Recognises the image formats we are willing to display inline, by magic bytes. */
export function sniffImage(head: Buffer): PreviewableType | null {
  const startsWith = (bytes: number[], offset = 0) => bytes.every((b, i) => head[offset + i] === b);
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith([0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) {
    return 'image/webp';
  }
  return null;
}

// Escaped on purpose: raw bidi characters in source are themselves a hazard.
const CONTROL_OR_BIDI = /[\p{Cc}\u{202A}-\u{202E}\u{2066}-\u{2069}]/gu;

/** A display name: no directories, control or bidi-override characters, ≤ 255 chars. */
export function sanitizeFileName(raw: string): string {
  const base = raw.split(/[/\\]/).pop() ?? '';
  const clean = base.replace(CONTROL_OR_BIDI, '').trim().slice(0, 255);
  return clean.length > 0 && clean !== '.' && clean !== '..' ? clean : 'file';
}

const MIME_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,62}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,62}$/;

/**
 * The type we store. Only sniffed images keep an image type (and may be
 * shown inline); a file merely *claiming* to be an image, SVG included,
 * becomes octet-stream. Other declared types are kept for display only:
 * downloads of non-previewable files are always served as attachments.
 */
export function storedMimeType(declared: string, sniffed: PreviewableType | null): string {
  if (sniffed) return sniffed;
  const type = declared.toLowerCase().trim();
  if (!MIME_PATTERN.test(type) || type.startsWith('image/')) return 'application/octet-stream';
  return type;
}

export interface ReceivedUpload {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} bytes`;
}

const tooLarge = (maxBytes: number) =>
  new AppError(413, 'PAYLOAD_TOO_LARGE', `Files can be at most ${formatBytes(maxBytes)}.`);
const oneFileOnly = () => badRequest('Send exactly one file, in the "file" field.');

/**
 * Streams the single `file` field of a multipart request into `sink`
 * without buffering it in memory. Rejects (and the sink sees an error, so
 * it can discard partial data) on oversize files, extra parts or a missing file.
 */
export function receiveUpload(
  req: Request,
  maxBytes: number,
  sink: (stream: Readable) => Promise<void>,
): Promise<ReceivedUpload> {
  if (!req.is('multipart/form-data')) {
    return Promise.reject(
      new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Upload the file as multipart/form-data.'),
    );
  }
  // Refuse obviously oversized requests before reading any of the body.
  const declaredLength = Number(req.headers['content-length'] ?? 0);
  if (declaredLength > maxBytes + 64 * 1024) return Promise.reject(tooLarge(maxBytes));

  return new Promise<ReceivedUpload>((resolve, reject) => {
    let parser: busboy.Busboy;
    try {
      parser = busboy({
        headers: req.headers,
        // Browsers send file names as raw UTF-8 (busboy defaults to latin1).
        defParamCharset: 'utf8',
        limits: { files: 1, fileSize: maxBytes + 1, fields: 0 },
      });
    } catch {
      reject(badRequest('Malformed multipart body.'));
      return;
    }

    let failure: Error | undefined;
    let upload: Promise<ReceivedUpload> | undefined;
    let meter: Transform | undefined;
    let settled = false;
    const settle = (outcome: () => void) => {
      if (settled) return;
      settled = true;
      outcome();
    };
    const fail = (error: Error) => {
      failure ??= error;
    };

    parser.on('file', (field, file, info) => {
      if (field !== 'file' || upload) {
        fail(oneFileOnly());
        file.resume();
        return;
      }
      let size = 0;
      let head = Buffer.alloc(0);
      meter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          size += chunk.length;
          if (head.length < 16) head = Buffer.concat([head, chunk]).subarray(0, 16);
          callback(null, chunk);
        },
      });
      // The sink may attach its own listeners a moment later (after mkdir);
      // until then an early error must not crash the process.
      meter.on('error', () => undefined);
      file.on('limit', () => {
        const error = tooLarge(maxBytes);
        fail(error);
        if (meter) file.unpipe(meter);
        meter?.destroy(error); // the sink's write fails and discards the partial file
        file.resume(); // drain the rest so the parser can finish
      });
      file.pipe(meter);
      const stream = meter;
      upload = sink(stream).then(() => ({
        fileName: sanitizeFileName(info.filename ?? ''),
        mimeType: storedMimeType(info.mimeType, sniffImage(head)),
        sizeBytes: size,
      }));
      upload.catch(() => undefined); // awaited below
    });
    parser.on('field', () => fail(oneFileOnly()));
    parser.on('fieldsLimit', () => fail(oneFileOnly()));
    parser.on('filesLimit', () => fail(oneFileOnly()));
    // A malformed or truncated body: stop the write and answer at once.
    parser.on('error', () => {
      const error = failure ?? badRequest('Malformed multipart body.');
      meter?.destroy(error);
      req.unpipe(parser);
      req.resume();
      const pending = upload ?? Promise.resolve();
      void pending.catch(() => undefined).then(() => settle(() => reject(error)));
    });

    parser.on('close', () => {
      if (!upload) {
        settle(() => reject(failure ?? badRequest('Attach a file in the "file" field.')));
        return;
      }
      upload.then(
        (result) => settle(() => (failure ? reject(failure) : resolve(result))),
        (error: unknown) =>
          settle(() =>
            reject(failure ?? (error instanceof Error ? error : new Error(String(error)))),
          ),
      );
    });

    req.pipe(parser);
  });
}
