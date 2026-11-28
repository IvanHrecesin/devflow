import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestEnv, TEST_WEB_ORIGIN } from '../helpers/app.js';
import { cookieHeader, login } from '../helpers/auth.js';
import { createProject, createTask } from '../helpers/content.js';
import { disconnectTestPrisma, resetDatabase } from '../helpers/db.js';
import {
  closeAllSockets,
  connectSocket,
  nextEvent,
  record,
  settle,
  startServer,
  subscribe,
  waitForDisconnect,
  type RunningServer,
} from '../helpers/realtime.js';
import { addMember, as, createWorkspace, signUp, type TestUser } from '../helpers/workspaces.js';

let server: RunningServer;
let ava: TestUser;
let priya: TestUser;
let leo: TestUser;
let acme: string;
let northwind: string;
let projectId: string;

beforeEach(async () => {
  await resetDatabase();
  server = await startServer();
  ava = await signUp(server.app, 'Ava');
  priya = await signUp(server.app, 'Priya');
  leo = await signUp(server.app, 'Leo');
  acme = (await createWorkspace(server.app, ava, 'Acme')).id;
  northwind = (await createWorkspace(server.app, leo, 'Northwind')).id;
  await addMember(acme, priya, 'MEMBER');
  projectId = (await createProject(server.app, ava, acme)).id;
});

afterEach(async () => {
  closeAllSockets();
  await server.close();
});

afterAll(async () => {
  await disconnectTestPrisma();
});

describe('connecting', () => {
  it.each([
    ['no token', undefined],
    ['a garbage token', 'not-a-jwt'],
  ])('is refused with %s', async (_label, token) => {
    await expect(connectSocket(server.url, token)).rejects.toThrow('UNAUTHORIZED');
  });

  it('is refused once the session has been signed out', async () => {
    const session = await login(server.app, 'priya@example.com');
    await request(server.app)
      .post('/api/auth/logout')
      .set('Origin', TEST_WEB_ORIGIN)
      .set('Cookie', cookieHeader(session.refreshToken))
      .expect(204);
    await expect(connectSocket(server.url, session.accessToken)).rejects.toThrow('UNAUTHORIZED');
  });
});

describe('workspace subscriptions', () => {
  it('are granted to members only, with the same answer as for unknown ids', async () => {
    const socket = await connectSocket(server.url, leo.token);
    expect(await subscribe(socket, northwind)).toEqual({ ok: true });
    expect(await subscribe(socket, acme)).toEqual({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await subscribe(socket, '01936f6e-7b1a-7c00-8000-000000000000')).toEqual({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
    expect(await subscribe(socket, 'nope')).toEqual({ ok: false, error: { code: 'BAD_REQUEST' } });
  });
});

describe('workspace events', () => {
  it('reach subscribed members, and nobody else', async () => {
    const priyaSocket = await connectSocket(server.url, priya.token);
    const leoSocket = await connectSocket(server.url, leo.token);
    const unsubscribed = await connectSocket(server.url, ava.token);
    await subscribe(priyaSocket, acme);
    await subscribe(leoSocket, northwind);
    const leoSaw = record(leoSocket, 'task.created');
    const unsubscribedSaw = record(unsubscribed, 'task.created');

    const created = nextEvent(priyaSocket, 'task.created');
    const task = await createTask(server.app, ava, acme, { projectId, title: 'Live' });
    expect(await created).toMatchObject({
      workspaceId: acme,
      actorId: ava.id,
      task: { id: task.id, key: 'WEB-1', title: 'Live' },
    });

    await settle();
    expect(leoSaw).toEqual([]);
    expect(unsubscribedSaw).toEqual([]);
  });

  it('cover moves, comments and deletions', async () => {
    const task = await createTask(server.app, ava, acme, { projectId });
    const socket = await connectSocket(server.url, priya.token);
    await subscribe(socket, acme);
    const api = as(server.app, ava);

    const moved = nextEvent(socket, 'task.updated');
    await api.post(`/api/workspaces/${acme}/tasks/${task.id}/move`).send({ status: 'DONE' });
    expect((await moved).task).toMatchObject({ id: task.id, status: 'DONE' });

    const commented = nextEvent(socket, 'comment.created');
    await api.post(`/api/workspaces/${acme}/tasks/${task.id}/comments`).send({ body: 'Nice' });
    expect((await commented).comment).toMatchObject({ taskId: task.id, body: 'Nice' });

    const deleted = nextEvent(socket, 'task.deleted');
    await api.delete(`/api/workspaces/${acme}/tasks/${task.id}`).expect(204);
    expect(await deleted).toEqual({
      workspaceId: acme,
      actorId: ava.id,
      taskId: task.id,
      projectId,
    });
  });

  it('are not sent for a change that failed', async () => {
    const task = await createTask(server.app, ava, acme, { projectId });
    const other = await createTask(server.app, ava, acme, { projectId, status: 'DONE' });
    const socket = await connectSocket(server.url, priya.token);
    await subscribe(socket, acme);
    const updates = record(socket, 'task.updated');

    // Anchor is in another column: 409, nothing committed, nothing announced.
    await as(server.app, ava)
      .post(`/api/workspaces/${acme}/tasks/${task.id}/move`)
      .send({ status: 'TODO', afterTaskId: other.id })
      .expect(409);
    await settle();
    expect(updates).toEqual([]);
  });
});

describe('personal events', () => {
  it('deliver notifications to the recipient without any subscription', async () => {
    const socket = await connectSocket(server.url, priya.token);
    const notified = nextEvent(socket, 'notification.created');
    await createTask(server.app, ava, acme, { projectId, assigneeId: priya.id });
    expect(await notified).toMatchObject({ workspaceId: acme });
  });
});

describe('losing access', () => {
  it('stops workspace events the moment a member is removed', async () => {
    const socket = await connectSocket(server.url, priya.token);
    await subscribe(socket, acme);
    const revoked = nextEvent(socket, 'workspace.access-revoked');

    await as(server.app, ava).delete(`/api/workspaces/${acme}/members/${priya.id}`).expect(204);
    expect(await revoked).toEqual({ workspaceId: acme });

    const seen = record(socket, 'task.created');
    await createTask(server.app, ava, acme, { projectId });
    await settle();
    expect(seen).toEqual([]);
    expect(await subscribe(socket, acme)).toEqual({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it("disconnects a session's sockets on logout, leaving other sessions connected", async () => {
    const laptop = await login(server.app, 'priya@example.com');
    const laptopSocket = await connectSocket(server.url, laptop.accessToken);
    const phoneSocket = await connectSocket(server.url, priya.token); // the sign-up session

    await request(server.app)
      .post('/api/auth/logout')
      .set('Origin', TEST_WEB_ORIGIN)
      .set('Cookie', cookieHeader(laptop.refreshToken))
      .expect(204);

    await waitForDisconnect(laptopSocket);
    await settle();
    expect(phoneSocket.connected).toBe(true);
  });

  it('disconnects when the access token expires', async () => {
    await server.close();
    server = await startServer({ env: createTestEnv({ ACCESS_TOKEN_TTL_SECONDS: '1' }) });
    const session = await login(server.app, 'priya@example.com');
    const socket = await connectSocket(server.url, session.accessToken);
    const expired = nextEvent(socket, 'session.expired', 3000);
    await expired;
    await waitForDisconnect(socket);
  });
});
