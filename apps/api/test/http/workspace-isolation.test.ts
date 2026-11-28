import type { InvitationResponse, LabelResponse, Paginated, TaskItem } from '@devflow/shared';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createProject, createTask } from '../helpers/content.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import {
  addMember,
  as,
  createWorkspace,
  roleOf,
  signUp,
  type TestUser,
} from '../helpers/workspaces.js';

/**
 * Leo owns Northwind; Ava owns Acme. Leo is an OWNER — the most privileged
 * role — but only of his own workspace. None of that may reach into Acme.
 */
const prisma = getTestPrisma();
let app: Express;
let ava: TestUser;
let priya: TestUser;
let leo: TestUser;
let acme: string;
let northwind: string;
let acmeInvitationId: string;
let acmeProject: string;
let acmeTask: string;
let acmeLabel: string;
let northwindProject: string;

beforeAll(async () => {
  await resetDatabase();
  app = createTestApp();
  ava = await signUp(app, 'Ava');
  priya = await signUp(app, 'Priya');
  leo = await signUp(app, 'Leo');
  acme = (await createWorkspace(app, ava, 'Acme')).id;
  northwind = (await createWorkspace(app, leo, 'Northwind')).id;
  await addMember(acme, priya, 'MEMBER');
  const res = await as(app, ava)
    .post(`/api/workspaces/${acme}/invitations`)
    .send({ email: 'new@example.com' })
    .expect(201);
  acmeInvitationId = (res.body as InvitationResponse).invitation.id;
  acmeProject = (await createProject(app, ava, acme, { key: 'WEB' })).id;
  acmeTask = (await createTask(app, ava, acme, { projectId: acmeProject, title: 'Secret' })).id;
  const label = await as(app, ava)
    .post(`/api/workspaces/${acme}/labels`)
    .send({ name: 'Bug', color: '#ef4444' })
    .expect(201);
  acmeLabel = (label.body as LabelResponse).label.id;
  northwindProject = (await createProject(app, leo, northwind, { key: 'NW' })).id;
});

afterAll(async () => {
  await disconnectTestPrisma();
});

describe('an owner of another workspace gets 404 on everything in Acme', () => {
  const routes: [string, (leoApi: ReturnType<typeof as>) => Promise<{ status: number }>][] = [
    ['GET workspace', (api) => api.get(`/api/workspaces/${acme}`)],
    ['PATCH workspace', (api) => api.patch(`/api/workspaces/${acme}`).send({ name: 'Pwned' })],
    ['DELETE workspace', (api) => api.delete(`/api/workspaces/${acme}`)],
    ['GET members', (api) => api.get(`/api/workspaces/${acme}/members`)],
    [
      'PATCH member',
      (api) => api.patch(`/api/workspaces/${acme}/members/${priya.id}`).send({ role: 'OWNER' }),
    ],
    ['DELETE member', (api) => api.delete(`/api/workspaces/${acme}/members/${priya.id}`)],
    ['GET invitations', (api) => api.get(`/api/workspaces/${acme}/invitations`)],
    [
      'POST invitation',
      (api) => api.post(`/api/workspaces/${acme}/invitations`).send({ email: 'leo2@example.com' }),
    ],
    [
      'DELETE invitation',
      (api) => api.delete(`/api/workspaces/${acme}/invitations/${acmeInvitationId}`),
    ],
    ['GET projects', (api) => api.get(`/api/workspaces/${acme}/projects`)],
    ['GET project', (api) => api.get(`/api/workspaces/${acme}/projects/${acmeProject}`)],
    [
      'POST project',
      (api) => api.post(`/api/workspaces/${acme}/projects`).send({ key: 'EVIL', name: 'x' }),
    ],
    ['GET tasks', (api) => api.get(`/api/workspaces/${acme}/tasks`)],
    ['GET task', (api) => api.get(`/api/workspaces/${acme}/tasks/${acmeTask}`)],
    [
      'PATCH task',
      (api) => api.patch(`/api/workspaces/${acme}/tasks/${acmeTask}`).send({ title: 'Pwned' }),
    ],
    [
      'move task',
      (api) => api.post(`/api/workspaces/${acme}/tasks/${acmeTask}/move`).send({ status: 'DONE' }),
    ],
    ['DELETE task', (api) => api.delete(`/api/workspaces/${acme}/tasks/${acmeTask}`)],
    ['GET labels', (api) => api.get(`/api/workspaces/${acme}/labels`)],
    ['GET activity', (api) => api.get(`/api/workspaces/${acme}/activity`)],
  ];

  it.each(routes)('%s', async (_label, call) => {
    const res = await call(as(app, leo));
    expect(res.status).toBe(404);
  });

  it('left Acme untouched', async () => {
    const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: acme } });
    expect(workspace.name).toBe('Acme');
    expect(await roleOf(acme, priya)).toBe('MEMBER');
    expect(await roleOf(acme, leo)).toBeUndefined();
    const invitation = await prisma.invitation.findUniqueOrThrow({
      where: { id: acmeInvitationId },
    });
    expect(invitation.revokedAt).toBeNull();
    expect(await prisma.invitation.count({ where: { email: 'leo2@example.com' } })).toBe(0);
    const task = await prisma.task.findUniqueOrThrow({ where: { id: acmeTask } });
    expect(task).toMatchObject({ title: 'Secret', status: 'TODO' });
    expect(await prisma.project.count({ where: { workspaceId: acme } })).toBe(1);
  });
});

describe("Acme ids used through Leo's own workspace", () => {
  it('cannot revoke an Acme invitation', async () => {
    await as(app, leo)
      .delete(`/api/workspaces/${northwind}/invitations/${acmeInvitationId}`)
      .expect(404);
    const invitation = await prisma.invitation.findUniqueOrThrow({
      where: { id: acmeInvitationId },
    });
    expect(invitation.revokedAt).toBeNull();
  });

  it('cannot change or remove an Acme member', async () => {
    await as(app, leo)
      .patch(`/api/workspaces/${northwind}/members/${priya.id}`)
      .send({ role: 'ADMIN' })
      .expect(404);
    await as(app, leo).delete(`/api/workspaces/${northwind}/members/${priya.id}`).expect(404);
    expect(await roleOf(acme, priya)).toBe('MEMBER');
  });
});

describe("Acme content referenced from Leo's own workspace", () => {
  const nw = () => `/api/workspaces/${northwind}`;

  it('cannot read, edit, move or delete an Acme task by id', async () => {
    const api = as(app, leo);
    const results = [
      await api.get(`${nw()}/tasks/${acmeTask}`),
      await api.patch(`${nw()}/tasks/${acmeTask}`).send({ title: 'Pwned' }),
      await api.post(`${nw()}/tasks/${acmeTask}/move`).send({ status: 'DONE' }),
      await api.delete(`${nw()}/tasks/${acmeTask}`),
      await api.get(`${nw()}/projects/${acmeProject}`),
      await api.post(`${nw()}/projects/${acmeProject}/members`).send({ userId: leo.id }),
      await api.patch(`${nw()}/labels/${acmeLabel}`).send({ name: 'x' }),
    ];
    expect(results.map((r) => r.status)).toEqual([404, 404, 404, 404, 404, 404, 404]);
    const task = await prisma.task.findUniqueOrThrow({ where: { id: acmeTask } });
    expect(task).toMatchObject({ title: 'Secret', status: 'TODO' });
  });

  it('cannot create a task in an Acme project or attach Acme labels or people', async () => {
    const api = as(app, leo);
    await api.post(`${nw()}/tasks`).send({ projectId: acmeProject, title: 'x' }).expect(404);
    await api
      .post(`${nw()}/tasks`)
      .send({ projectId: northwindProject, title: 'x', labelIds: [acmeLabel] })
      .expect(400);
    await api
      .post(`${nw()}/tasks`)
      .send({ projectId: northwindProject, title: 'x', assigneeId: ava.id })
      .expect(400);
  });

  it('finds nothing of Acme by filtering on its ids or searching', async () => {
    const res = await as(app, leo)
      .get(`${nw()}/tasks`)
      .query({ projectId: acmeProject, includeArchived: true })
      .expect(200);
    expect((res.body as Paginated<TaskItem>).items).toEqual([]);
    const search = await as(app, leo).get(`${nw()}/tasks`).query({ q: 'Secret' }).expect(200);
    expect((search.body as Paginated<TaskItem>).items).toEqual([]);
    const byKey = await as(app, leo).get(`${nw()}/tasks`).query({ q: 'WEB-1' }).expect(200);
    expect((byKey.body as Paginated<TaskItem>).items).toEqual([]);
  });
});

describe('comments and attachments of Acme', () => {
  let commentId: string;
  let attachmentId: string;

  beforeAll(async () => {
    const comment = await as(app, ava)
      .post(`/api/workspaces/${acme}/tasks/${acmeTask}/comments`)
      .send({ body: 'Internal note' })
      .expect(201);
    commentId = (comment.body as { comment: { id: string } }).comment.id;
    const file = await as(app, ava)
      .post(`/api/workspaces/${acme}/tasks/${acmeTask}/attachments`)
      .attach('file', Buffer.from('secret plans'), 'plans.txt');
    attachmentId = (file.body as { attachment: { id: string } }).attachment.id;
  });

  it('are unreachable through the Acme URLs', async () => {
    const api = as(app, leo);
    const base = `/api/workspaces/${acme}`;
    const results = [
      await api.get(`${base}/tasks/${acmeTask}/comments`),
      await api.post(`${base}/tasks/${acmeTask}/comments`).send({ body: 'x' }),
      await api.patch(`${base}/tasks/${acmeTask}/comments/${commentId}`).send({ body: 'x' }),
      await api.delete(`${base}/tasks/${acmeTask}/comments/${commentId}`),
      await api.get(`${base}/tasks/${acmeTask}/attachments`),
      await api
        .post(`${base}/tasks/${acmeTask}/attachments`)
        .attach('file', Buffer.from('x'), 'x.txt'),
      await api.get(`${base}/attachments/${attachmentId}/content`),
      await api.delete(`${base}/attachments/${attachmentId}`),
    ];
    expect(results.map((r) => r.status)).toEqual([404, 404, 404, 404, 404, 404, 404, 404]);
  });

  it("are unreachable through Leo's own workspace URLs", async () => {
    const api = as(app, leo);
    const base = `/api/workspaces/${northwind}`;
    const results = [
      await api.get(`${base}/tasks/${acmeTask}/comments`),
      await api.get(`${base}/tasks/${acmeTask}/attachments`),
      await api.get(`${base}/attachments/${attachmentId}/content`),
      await api.delete(`${base}/attachments/${attachmentId}`),
    ];
    expect(results.map((r) => r.status)).toEqual([404, 404, 404, 404]);
    expect(await prisma.comment.count({ where: { id: commentId } })).toBe(1);
    expect(await prisma.attachment.count({ where: { id: attachmentId } })).toBe(1);
  });
});
