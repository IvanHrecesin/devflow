import type { DashboardResponse, TaskDetail } from '@devflow/shared';
import type { Express } from 'express';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { formatDateOnly, todayUtc } from '../../src/lib/dates.js';
import { createTestApp } from '../helpers/app.js';
import { createProject, createTask } from '../helpers/content.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import { addMember, as, createWorkspace, signUp, type TestUser } from '../helpers/workspaces.js';

const prisma = getTestPrisma();
const DAY = 86_400_000;
const today = todayUtc();
const day = (offset: number) => formatDateOnly(new Date(today.getTime() + offset * DAY));
/** Midday UTC on the given day, safely inside it. */
const at = (offset: number) => new Date(today.getTime() + offset * DAY + 12 * 3_600_000);

let app: Express;
let ws: string;
let ava: TestUser;
let priya: TestUser;
let marcus: TestUser;
let webId: string;
let oldId: string;
let web1: TaskDetail;

beforeEach(async () => {
  await resetDatabase();
  app = createTestApp();
  ava = await signUp(app, 'Ava');
  priya = await signUp(app, 'Priya');
  marcus = await signUp(app, 'Marcus');
  const leo = await signUp(app, 'Leo');
  ws = (await createWorkspace(app, ava, 'Acme')).id;
  await addMember(ws, priya, 'MEMBER');
  await addMember(ws, marcus, 'MEMBER');

  webId = (await createProject(app, ava, ws, { key: 'WEB', name: 'Website' })).id;
  const apiId = (await createProject(app, ava, ws, { key: 'API', name: 'API' })).id;
  oldId = (await createProject(app, ava, ws, { key: 'OLD', name: 'Legacy' })).id;
  const task = (projectId: string, input: Record<string, unknown>) =>
    createTask(app, ava, ws, { projectId, ...input });

  web1 = await task(webId, {
    status: 'TODO',
    priority: 'URGENT',
    assigneeId: priya.id,
    dueDate: day(-3),
  });
  await task(webId, {
    status: 'IN_PROGRESS',
    priority: 'HIGH',
    assigneeId: priya.id,
    dueDate: day(2),
  });
  const web3 = await task(webId, { status: 'DONE', dueDate: day(-5) });
  await task(webId, { status: 'BACKLOG' });
  await task(apiId, {
    status: 'IN_REVIEW',
    priority: 'MEDIUM',
    assigneeId: ava.id,
    dueDate: day(10),
  });
  await task(apiId, { status: 'DONE' });
  await task(apiId, { status: 'TODO', priority: 'LOW', assigneeId: marcus.id, dueDate: day(-1) });
  await task(oldId, { status: 'TODO', assigneeId: priya.id, dueDate: day(-10) });
  await as(app, ava).post(`/api/workspaces/${ws}/projects/${oldId}/archive`).expect(200);

  // Backdate for the throughput series.
  await prisma.task.update({ where: { id: web1.id }, data: { createdAt: at(-6) } });
  await prisma.task.update({ where: { id: web3.id }, data: { completedAt: at(-1) } });

  // Another workspace's work must never show up.
  const northwind = (await createWorkspace(app, leo, 'Northwind')).id;
  const nw = (await createProject(app, leo, northwind, { key: 'NW' })).id;
  await createTask(app, leo, northwind, { projectId: nw, dueDate: day(-2) });
});

afterAll(async () => {
  await disconnectTestPrisma();
});

async function dashboard(user: TestUser, query: Record<string, string | number> = {}) {
  const res = await as(app, user).get(`/api/workspaces/${ws}/dashboard`).query(query).expect(200);
  return res.body as DashboardResponse;
}

describe('GET /dashboard', () => {
  it('computes the totals from real data, excluding archived projects and other workspaces', async () => {
    const d = await dashboard(priya);
    expect(d.today).toBe(day(0));
    expect(d.totals).toEqual({
      total: 7,
      open: 5,
      done: 2,
      overdue: 2, // WEB-1 and API-3; done and archived tasks don't count
      dueSoon: 1, // WEB-2
      unassigned: 1, // WEB-4
      assignedToMe: 2, // Priya: WEB-1, WEB-2
    });
  });

  it('breaks tasks down by status (board order) and open tasks by priority', async () => {
    const d = await dashboard(priya);
    expect(d.byStatus).toEqual([
      { status: 'BACKLOG', count: 1 },
      { status: 'TODO', count: 2 },
      { status: 'IN_PROGRESS', count: 1 },
      { status: 'IN_REVIEW', count: 1 },
      { status: 'DONE', count: 2 },
    ]);
    expect(d.byPriority).toEqual([
      { priority: 'URGENT', count: 1 },
      { priority: 'HIGH', count: 1 },
      { priority: 'MEDIUM', count: 1 },
      { priority: 'LOW', count: 1 },
      { priority: 'NONE', count: 1 },
    ]);
    expect(d.byStatus.reduce((sum, s) => sum + s.count, 0)).toBe(d.totals.total);
  });

  it('reports progress for active projects only', async () => {
    const d = await dashboard(priya);
    expect(d.projects.map((p) => [p.key, p.total, p.done, p.overdue, p.progress])).toEqual([
      ['API', 3, 1, 1, 0.333],
      ['WEB', 4, 1, 1, 0.25],
    ]);
  });

  it('builds a zero-filled daily series of created and completed tasks', async () => {
    const d = await dashboard(priya, { days: 7 });
    expect(d.throughput).toHaveLength(7);
    expect(d.throughput[0]?.date).toBe(day(-6));
    expect(d.throughput[6]?.date).toBe(day(0));
    expect(d.throughput.map((p) => p.created)).toEqual([1, 0, 0, 0, 0, 0, 6]);
    expect(d.throughput.map((p) => p.completed)).toEqual([0, 0, 0, 0, 0, 1, 1]);
  });

  it('shows open work per person, busiest first', async () => {
    // Finished work is not workload.
    await createTask(app, ava, ws, { projectId: webId, status: 'DONE', assigneeId: marcus.id });
    await createTask(app, ava, ws, { projectId: webId, status: 'DONE', assigneeId: marcus.id });
    const d = await dashboard(priya);
    expect(d.workload.map((w) => [w.user.name, w.open, w.overdue])).toEqual([
      ['Priya', 2, 1],
      ['Ava', 1, 0],
      ['Marcus', 1, 1],
    ]);
  });

  it('lists the most overdue tasks and the caller’s next tasks', async () => {
    const d = await dashboard(priya);
    expect(d.overdueTasks.map((t) => t.key)).toEqual(['WEB-1', 'API-3']);
    expect(d.myTasks.map((t) => t.key)).toEqual(['WEB-1', 'WEB-2']);
    expect((await dashboard(marcus)).myTasks.map((t) => t.key)).toEqual(['API-3']);
  });

  it('narrows everything to one project, including an archived one', async () => {
    const web = await dashboard(priya, { projectId: webId });
    expect(web.projectId).toBe(webId);
    expect(web.totals).toMatchObject({ total: 4, done: 1, overdue: 1 });
    expect(web.projects.map((p) => p.key)).toEqual(['WEB']);
    expect(web.workload.map((w) => w.user.name)).toEqual(['Priya']);

    const legacy = await dashboard(priya, { projectId: oldId });
    expect(legacy.totals).toMatchObject({ total: 1, overdue: 1 });
  });

  it('reflects changes immediately', async () => {
    await as(app, priya)
      .post(`/api/workspaces/${ws}/tasks/${web1.id}/move`)
      .send({ status: 'DONE' })
      .expect(200);
    const d = await dashboard(priya, { days: 7 });
    expect(d.totals).toMatchObject({ done: 3, open: 4, overdue: 1, assignedToMe: 1 });
    expect(d.throughput.at(-1)?.completed).toBe(2);
  });

  it('works for an empty workspace', async () => {
    const empty = (await createWorkspace(app, priya, 'Empty')).id;
    const res = await as(app, priya).get(`/api/workspaces/${empty}/dashboard`).expect(200);
    const d = res.body as DashboardResponse;
    expect(d.totals).toEqual({
      total: 0,
      open: 0,
      done: 0,
      overdue: 0,
      dueSoon: 0,
      unassigned: 0,
      assignedToMe: 0,
    });
    expect(d.throughput).toHaveLength(30);
    expect(d.throughput.every((p) => p.created === 0 && p.completed === 0)).toBe(true);
    expect(d.projects).toEqual([]);
    expect(d.workload).toEqual([]);
  });

  it('validates the query and hides other workspaces', async () => {
    await as(app, priya).get(`/api/workspaces/${ws}/dashboard`).query({ days: 6 }).expect(400);
    await as(app, priya).get(`/api/workspaces/${ws}/dashboard`).query({ days: 91 }).expect(400);
    await as(app, priya)
      .get(`/api/workspaces/${ws}/dashboard`)
      .query({ projectId: '01936f6e-7b1a-7c00-8000-000000000000' })
      .expect(404);

    const leo = await signUp(app, 'Leonard');
    await as(app, leo).get(`/api/workspaces/${ws}/dashboard`).expect(404);
  });
});
