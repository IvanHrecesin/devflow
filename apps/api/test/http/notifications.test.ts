import type { NotificationItem, Paginated, UnreadCountResponse } from '@devflow/shared';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createProject, createTask } from '../helpers/content.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import { addMember, as, createWorkspace, signUp, type TestUser } from '../helpers/workspaces.js';

const prisma = getTestPrisma();
let app: Express;
let ava: TestUser;
let priya: TestUser;
let acme: string;
let northwind: string;

beforeEach(async () => {
  await resetDatabase();
  app = createTestApp();
  ava = await signUp(app, 'Ava');
  priya = await signUp(app, 'Priya');
  acme = (await createWorkspace(app, ava, 'Acme')).id;
  northwind = (await createWorkspace(app, ava, 'Northwind')).id;
  await addMember(acme, priya, 'MEMBER');
  await addMember(northwind, priya, 'MEMBER');
  const web = (await createProject(app, ava, acme, { key: 'WEB' })).id;
  const site = (await createProject(app, ava, northwind, { key: 'NW' })).id;
  // Ava assigns Priya three tasks: two in Acme, one in Northwind.
  await createTask(app, ava, acme, { projectId: web, title: 'First', assigneeId: priya.id });
  await createTask(app, ava, acme, { projectId: web, title: 'Second', assigneeId: priya.id });
  await createTask(app, ava, northwind, { projectId: site, title: 'Third', assigneeId: priya.id });
});

afterAll(async () => {
  await disconnectTestPrisma();
});

async function list(user: TestUser, query: Record<string, string | boolean> = {}) {
  const res = await as(app, user).get('/api/notifications').query(query).expect(200);
  return (res.body as Paginated<NotificationItem>).items;
}

async function unread(user: TestUser, workspaceId?: string) {
  const res = await as(app, user)
    .get('/api/notifications/unread-count')
    .query(workspaceId ? { workspaceId } : {})
    .expect(200);
  return (res.body as UnreadCountResponse).count;
}

describe('GET /api/notifications', () => {
  it("lists the caller's notifications, newest first, with task and actor", async () => {
    const items = await list(priya);
    expect(items.map((n) => n.task?.key)).toEqual(['NW-1', 'WEB-2', 'WEB-1']);
    expect(items[0]).toMatchObject({
      type: 'TASK_ASSIGNED',
      workspaceId: northwind,
      actor: { id: ava.id, name: 'Ava' },
      task: { key: 'NW-1', title: 'Third' },
      readAt: null,
    });
    expect(await list(ava)).toEqual([]); // her own actions do not notify her
  });

  it('filters by workspace and read state', async () => {
    expect((await list(priya, { workspaceId: acme })).map((n) => n.task?.key)).toEqual([
      'WEB-2',
      'WEB-1',
    ]);
    const [latest] = await list(priya);
    await as(app, priya)
      .post(`/api/notifications/${latest?.id ?? ''}/read`)
      .expect(200);
    expect(await list(priya, { unread: true })).toHaveLength(2);
    expect(await list(priya, { unread: false })).toHaveLength(1);
  });

  it('requires sign-in', async () => {
    await request(app).get('/api/notifications').expect(401);
  });
});

describe('unread counts and marking read', () => {
  it('counts unread overall and per workspace', async () => {
    expect(await unread(priya)).toBe(3);
    expect(await unread(priya, acme)).toBe(2);
    expect(await unread(priya, northwind)).toBe(1);
  });

  it('marks one as read, idempotently', async () => {
    const [first] = await list(priya);
    const id = first?.id ?? '';
    const res = await as(app, priya).post(`/api/notifications/${id}/read`).expect(200);
    const readAt = (res.body as { notification: NotificationItem }).notification.readAt;
    expect(readAt).not.toBeNull();
    const again = await as(app, priya).post(`/api/notifications/${id}/read`).expect(200);
    expect((again.body as { notification: NotificationItem }).notification.readAt).toBe(readAt);
    expect(await unread(priya)).toBe(2);
  });

  it('marks all read, optionally per workspace', async () => {
    const res = await as(app, priya)
      .post('/api/notifications/read-all')
      .send({ workspaceId: acme })
      .expect(200);
    expect(res.body).toEqual({ updated: 2 });
    expect(await unread(priya)).toBe(1);
    await as(app, priya).post('/api/notifications/read-all').expect(200);
    expect(await unread(priya)).toBe(0);
  });

  it("never touches someone else's notifications", async () => {
    const [mine] = await list(priya);
    await as(app, ava)
      .post(`/api/notifications/${mine?.id ?? ''}/read`)
      .expect(404);
    await as(app, ava).post('/api/notifications/read-all').expect(200);
    expect(await unread(priya)).toBe(3);
  });

  it('drops notifications of a workspace the user is removed from', async () => {
    await as(app, ava).delete(`/api/workspaces/${acme}/members/${priya.id}`).expect(204);
    expect(await unread(priya)).toBe(1);
    expect(await prisma.notification.count({ where: { workspaceId: acme } })).toBe(0);
  });
});
