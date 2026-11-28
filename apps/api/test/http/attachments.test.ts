import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { ApiErrorBody, AttachmentItem, AttachmentResponse } from '@devflow/shared';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, createTestEnv, TEST_STORAGE_DIR } from '../helpers/app.js';
import { createProject, createTask } from '../helpers/content.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import { addMember, as, createWorkspace, signUp, type TestUser } from '../helpers/workspaces.js';

const prisma = getTestPrisma();
const MAX_BYTES = 64 * 1024;
let app: Express;
let ws: string;
let projectId: string;
let taskId: string;
let owner: TestUser;
let member: TestUser;
let other: TestUser;

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fake png body'),
]);

beforeEach(async () => {
  await resetDatabase();
  app = createTestApp({ env: createTestEnv({ MAX_UPLOAD_BYTES: String(MAX_BYTES) }) });
  owner = await signUp(app, 'Ava');
  member = await signUp(app, 'Priya');
  other = await signUp(app, 'Sofia');
  ws = (await createWorkspace(app, owner)).id;
  await addMember(ws, member, 'MEMBER');
  await addMember(ws, other, 'MEMBER');
  projectId = (await createProject(app, owner, ws)).id;
  taskId = (await createTask(app, member, ws, { projectId })).id;
});

afterAll(async () => {
  await disconnectTestPrisma();
});

const taskUrl = (id = taskId) => `/api/workspaces/${ws}/tasks/${id}/attachments`;
const fileUrl = (id: string, suffix = '') => `/api/workspaces/${ws}/attachments/${id}${suffix}`;
const storedPath = (key: string) => join(TEST_STORAGE_DIR, ...key.split('/'));

async function upload(
  user: TestUser,
  content: Buffer,
  fileName: string,
  contentType: string,
): Promise<AttachmentItem> {
  const res = await as(app, user)
    .post(taskUrl())
    .attach('file', content, { filename: fileName, contentType });
  if (res.status !== 201) throw new Error(`upload: ${res.status} ${res.text}`);
  return (res.body as AttachmentResponse).attachment;
}

function download(user: TestUser, id: string) {
  return as(app, user)
    .get(fileUrl(id, '/content'))
    .buffer(true)
    .parse((res, callback) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => callback(null, Buffer.concat(chunks)));
    });
}

describe('uploading', () => {
  it('stores the bytes, records the file and logs it', async () => {
    const attachment = await upload(member, Buffer.from('hello, world'), 'notes.txt', 'text/plain');
    expect(attachment).toMatchObject({
      taskId,
      fileName: 'notes.txt',
      mimeType: 'text/plain',
      sizeBytes: 12,
      uploadedBy: { id: member.id, name: 'Priya' },
      previewable: false,
    });
    const row = await prisma.attachment.findUniqueOrThrow({ where: { id: attachment.id } });
    expect(row.storageKey).toMatch(new RegExp(`^${ws}/[0-9a-f-]{36}$`));
    expect(existsSync(storedPath(row.storageKey))).toBe(true);

    const activity = await prisma.activity.findFirstOrThrow({
      where: { type: 'ATTACHMENT_ADDED' },
    });
    expect(activity.data).toEqual({ key: 'WEB-1', fileName: 'notes.txt' });

    const list = await as(app, other).get(taskUrl()).expect(200);
    expect((list.body as { items: AttachmentItem[] }).items.map((a) => a.id)).toEqual([
      attachment.id,
    ]);
  });

  it('trusts the image type only when the bytes match', async () => {
    const real = await upload(member, PNG, 'shot.png', 'image/png');
    expect(real).toMatchObject({ mimeType: 'image/png', previewable: true });

    const fake = await upload(
      member,
      Buffer.from('<script>alert(1)</script>'),
      'x.png',
      'image/png',
    );
    expect(fake).toMatchObject({ mimeType: 'application/octet-stream', previewable: false });

    const svg = await upload(
      member,
      Buffer.from('<svg onload="alert(1)"/>'),
      'x.svg',
      'image/svg+xml',
    );
    expect(svg).toMatchObject({ mimeType: 'application/octet-stream', previewable: false });
  });

  it('cleans up the file name', async () => {
    // A Windows-style path plus a right-to-left override (U+202E) that would
    // visually disguise the extension.
    const rawName = ['..', '..', `secret${String.fromCharCode(0x202e)}report.txt`].join('\\');
    const attachment = await upload(member, Buffer.from('x'), rawName, 'text/plain');
    expect(attachment.fileName).toBe('secretreport.txt');
  });

  it('rejects files over the limit without leaving anything behind', async () => {
    const res = await as(app, member)
      .post(taskUrl())
      .attach('file', Buffer.alloc(MAX_BYTES + 1, 1), { filename: 'big.bin' });
    expect(res.status).toBe(413);
    expect((res.body as ApiErrorBody).error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(await prisma.attachment.count()).toBe(0);
    // The workspace folder may have been created for the attempt; it must hold nothing.
    const leftovers = existsSync(join(TEST_STORAGE_DIR, ws))
      ? readdirSync(join(TEST_STORAGE_DIR, ws))
      : [];
    expect(leftovers).toEqual([]);
  });

  it('accepts a file of exactly the limit', async () => {
    const attachment = await upload(
      member,
      Buffer.alloc(MAX_BYTES, 1),
      'edge.bin',
      'application/octet-stream',
    );
    expect(attachment.sizeBytes).toBe(MAX_BYTES);
  });

  it.each([
    ['a JSON body', (r: request.Test) => r.send({ file: 'x' }), 415],
    ['no file', (r: request.Test) => r.field('note', 'x'), 400],
    [
      'the wrong field name',
      (r: request.Test) => r.attach('upload', Buffer.from('x'), 'a.txt'),
      400,
    ],
    [
      'two files',
      (r: request.Test) =>
        r.attach('file', Buffer.from('a'), 'a.txt').attach('file', Buffer.from('b'), 'b.txt'),
      400,
    ],
  ])('rejects %s', async (_label, build, status) => {
    const res = await build(as(app, member).post(taskUrl()));
    expect(res.status).toBe(status);
    expect(await prisma.attachment.count()).toBe(0);
  });

  it('is refused on archived projects and for unknown tasks', async () => {
    await as(app, owner).post(`/api/workspaces/${ws}/projects/${projectId}/archive`).expect(200);
    const archived = await as(app, member)
      .post(taskUrl())
      .attach('file', Buffer.from('x'), 'a.txt');
    expect(archived.status).toBe(409);
    const unknown = await as(app, member)
      .post(taskUrl('01936f6e-7b1a-7c00-8000-000000000000'))
      .attach('file', Buffer.from('x'), 'a.txt');
    expect(unknown.status).toBe(404);
  });

  it('requires a bearer token (cross-site forms cannot upload)', async () => {
    const res = await request(app).post(taskUrl()).attach('file', Buffer.from('x'), 'a.txt');
    expect(res.status).toBe(401);
  });
});

describe('downloading', () => {
  it('serves verified images inline and everything else as a download', async () => {
    const image = await upload(member, PNG, 'shot.png', 'image/png');
    const html = await upload(member, Buffer.from('<h1>hi</h1>'), 'page.html', 'text/html');

    const img = await download(other, image.id).expect(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['content-disposition']).toMatch(/^inline; filename="shot.png"/);
    expect(img.body).toEqual(PNG);

    const page = await download(other, html.id).expect(200);
    expect(page.headers['content-type']).toBe('application/octet-stream');
    expect(page.headers['content-disposition']).toMatch(/^attachment;/);
    expect(page.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(page.headers['x-content-type-options']).toBe('nosniff');
    expect((page.body as Buffer).toString()).toBe('<h1>hi</h1>');
  });

  it('encodes non-ASCII file names safely', async () => {
    // (Quotes are covered by the unit test: multipart clients send them as %22.)
    const attachment = await upload(member, Buffer.from('x'), 'Größe final.txt', 'text/plain');
    expect(attachment.fileName).toBe('Größe final.txt');
    const res = await download(other, attachment.id).expect(200);
    expect(res.headers['content-disposition']).toBe(
      `attachment; filename="Gr__e final.txt"; filename*=UTF-8''Gr%C3%B6%C3%9Fe%20final.txt`,
    );
  });

  it('answers 404 when the stored file has gone missing', async () => {
    const attachment = await upload(member, Buffer.from('x'), 'a.txt', 'text/plain');
    const row = await prisma.attachment.findUniqueOrThrow({ where: { id: attachment.id } });
    rmSync(storedPath(row.storageKey));
    await download(other, attachment.id).expect(404);
  });
});

describe('deleting', () => {
  it('is for the uploader or an admin, and removes the stored file', async () => {
    const attachment = await upload(member, Buffer.from('x'), 'a.txt', 'text/plain');
    const { storageKey } = await prisma.attachment.findUniqueOrThrow({
      where: { id: attachment.id },
    });
    await as(app, other).delete(fileUrl(attachment.id)).expect(403);
    await as(app, member).delete(fileUrl(attachment.id)).expect(204);
    expect(existsSync(storedPath(storageKey))).toBe(false);

    const second = await upload(member, Buffer.from('y'), 'b.txt', 'text/plain');
    await as(app, owner).delete(fileUrl(second.id)).expect(204);
  });

  it('removes stored files when their task is deleted', async () => {
    const attachment = await upload(member, Buffer.from('x'), 'a.txt', 'text/plain');
    const { storageKey } = await prisma.attachment.findUniqueOrThrow({
      where: { id: attachment.id },
    });
    await as(app, member).delete(`/api/workspaces/${ws}/tasks/${taskId}`).expect(204);
    expect(existsSync(storedPath(storageKey))).toBe(false);
  });

  it('removes every stored file when the workspace is deleted', async () => {
    await upload(member, Buffer.from('x'), 'a.txt', 'text/plain');
    expect(existsSync(join(TEST_STORAGE_DIR, ws))).toBe(true);
    await as(app, owner).delete(`/api/workspaces/${ws}`).expect(204);
    expect(existsSync(join(TEST_STORAGE_DIR, ws))).toBe(false);
  });
});
