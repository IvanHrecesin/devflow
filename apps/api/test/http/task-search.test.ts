import {
  TASK_SORTS,
  type ActivityItem,
  type LabelItem,
  type LabelResponse,
  type Paginated,
  type TaskItem,
} from '@devflow/shared';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatDateOnly } from '../../src/lib/dates.js';
import { createTestApp } from '../helpers/app.js';
import { createProject, createTask, fetchAll } from '../helpers/content.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import { addMember, as, createWorkspace, signUp, type TestUser } from '../helpers/workspaces.js';

/** One fixed data set, queried many ways. */
let app: Express;
let ws: string;
let ava: TestUser;
let priya: TestUser;
let web: string;
let api: string;
let bugId: string;

const day = (offset: number) => formatDateOnly(new Date(Date.now() + offset * 86_400_000));

beforeAll(async () => {
  await resetDatabase();
  app = createTestApp();
  ava = await signUp(app, 'Ava');
  priya = await signUp(app, 'Priya');
  ws = (await createWorkspace(app, ava)).id;
  await addMember(ws, priya, 'MEMBER');
  web = (await createProject(app, ava, ws, { key: 'WEB', name: 'Website' })).id;
  api = (await createProject(app, ava, ws, { key: 'API', name: 'API' })).id;
  const legacy = (await createProject(app, ava, ws, { key: 'OLD', name: 'Legacy' })).id;
  const res = await as(app, ava)
    .post(`/api/workspaces/${ws}/labels`)
    .send({ name: 'Bug', color: '#ef4444' })
    .expect(201);
  bugId = (res.body as LabelResponse).label.id;

  const make = (projectId: string, title: string, extra: Record<string, unknown> = {}) =>
    createTask(app, ava, ws, { projectId, title, ...extra });
  await make(web, 'Login page crashes', {
    priority: 'URGENT',
    assigneeId: priya.id,
    dueDate: day(-3),
    labelIds: [bugId],
  }); // WEB-1, overdue
  await make(web, 'Polish landing copy', { priority: 'LOW', dueDate: day(5) }); // WEB-2
  await make(web, 'Ship pricing page', { status: 'DONE', dueDate: day(-10) }); // WEB-3, done
  await make(api, 'Rate limit login', {
    priority: 'HIGH',
    assigneeId: ava.id,
    description: 'Mitigates credential stuffing',
  }); // API-1
  await make(api, 'Document endpoints', { status: 'IN_PROGRESS', labelIds: [bugId] }); // API-2
  await make(legacy, 'Old login form'); // OLD-1, archived below
  await as(app, ava).post(`/api/workspaces/${ws}/projects/${legacy}/archive`).expect(200);
});

afterAll(async () => {
  await disconnectTestPrisma();
});

async function search(query: Record<string, string | number | boolean>, user = ava) {
  const res = await as(app, user).get(`/api/workspaces/${ws}/tasks`).query(query);
  if (res.status !== 200) throw new Error(`${res.status} ${res.text}`);
  return (res.body as Paginated<TaskItem>).items.map((t) => t.key).sort();
}

describe('GET /tasks filters', () => {
  it.each<[string, Record<string, string | boolean>, string[]]>([
    ['everything (archived projects excluded)', {}, ['API-1', 'API-2', 'WEB-1', 'WEB-2', 'WEB-3']],
    [
      'including archived projects',
      { includeArchived: true },
      ['API-1', 'API-2', 'OLD-1', 'WEB-1', 'WEB-2', 'WEB-3'],
    ],
    ['text in the title, any case', { q: 'LOGIN' }, ['API-1', 'WEB-1']],
    ['text in the description', { q: 'credential' }, ['API-1']],
    ['a task key', { q: 'web-2' }, ['WEB-2']],
    ['one project', { projectId: '{web}' }, ['WEB-1', 'WEB-2', 'WEB-3']],
    ['several statuses', { status: 'IN_PROGRESS,DONE' }, ['API-2', 'WEB-3']],
    ['priority', { priority: 'URGENT,HIGH' }, ['API-1', 'WEB-1']],
    ['assignee "me"', { assignee: 'me' }, ['API-1']],
    ['a user or unassigned', { assignee: '{priya},none' }, ['API-2', 'WEB-1', 'WEB-2', 'WEB-3']],
    ['label', { labelId: '{bug}' }, ['API-2', 'WEB-1']],
    ['overdue (not done, due before today)', { overdue: true }, ['WEB-1']],
    ['due date range', { dueFrom: '{-5}', dueTo: '{10}' }, ['WEB-1', 'WEB-2']],
    ['combined filters', { q: 'login', priority: 'URGENT', projectId: '{web}' }, ['WEB-1']],
  ])('%s', async (_label, raw, expected) => {
    const query = Object.fromEntries(
      Object.entries(raw).map(([k, v]) => [
        k,
        typeof v === 'string'
          ? v
              .replace('{web}', web)
              .replace('{priya}', priya.id)
              .replace('{bug}', bugId)
              .replace('{-5}', day(-5))
              .replace('{10}', day(10))
          : v,
      ]),
    );
    expect(await search(query)).toEqual(expected);
  });

  it('accepts repeated parameters as well as comma lists', async () => {
    const res = await as(app, ava).get(
      `/api/workspaces/${ws}/tasks?status=IN_PROGRESS&status=DONE`,
    );
    expect((res.body as Paginated<TaskItem>).items.map((t) => t.key).sort()).toEqual([
      'API-2',
      'WEB-3',
    ]);
  });

  it('rejects invalid filters with field details', async () => {
    const res = await as(app, ava)
      .get(`/api/workspaces/${ws}/tasks`)
      .query({ status: 'NOPE', dueFrom: '2027-13-01', sort: 'random', limit: 0 })
      .expect(400);
    expect(res.body).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });
});

describe('GET /tasks sorting and paging', () => {
  it.each(TASK_SORTS)('pages through every task exactly once when sorted by %s', async (sort) => {
    const all = await as(app, ava)
      .get(`/api/workspaces/${ws}/tasks`)
      .query({ sort, limit: 100 })
      .expect(200);
    const expected = (all.body as Paginated<TaskItem>).items.map((t) => t.key);

    const paged = await fetchAll(async (cursor) => {
      const res = await as(app, ava)
        .get(`/api/workspaces/${ws}/tasks`)
        .query({ sort, limit: 2, ...(cursor && { cursor }) })
        .expect(200);
      return res.body as Paginated<TaskItem>;
    });
    expect(paged.map((t) => t.key)).toEqual(expected);
    expect(expected).toHaveLength(5);
  });

  it('orders by the documented rules', async () => {
    const keys = async (sort: string) => {
      const res = await as(app, ava).get(`/api/workspaces/${ws}/tasks`).query({ sort });
      return (res.body as Paginated<TaskItem>).items.map((t) => t.key);
    };
    expect(await keys('newest')).toEqual(['API-2', 'API-1', 'WEB-3', 'WEB-2', 'WEB-1']);
    expect(await keys('due')).toEqual(['WEB-3', 'WEB-1', 'WEB-2', 'API-1', 'API-2']);
    expect((await keys('priority')).slice(0, 2)).toEqual(['WEB-1', 'API-1']);
  });
});

describe('labels', () => {
  const labelsUrl = () => `/api/workspaces/${ws}/labels`;

  it('lists labels with usage counts', async () => {
    const res = await as(app, priya).get(labelsUrl()).expect(200);
    expect((res.body as { items: LabelItem[] }).items).toEqual([
      { id: bugId, name: 'Bug', color: '#ef4444', taskCount: 2 },
    ]);
  });

  it('lets members create labels but only admins rename or delete them', async () => {
    const created = await as(app, priya)
      .post(labelsUrl())
      .send({ name: 'Docs', color: '#0EA5E9' })
      .expect(201);
    const docs = (created.body as LabelResponse).label;
    expect(docs.color).toBe('#0ea5e9');

    await as(app, priya).post(labelsUrl()).send({ name: 'Docs', color: '#000000' }).expect(409);
    await as(app, priya).patch(`${labelsUrl()}/${docs.id}`).send({ name: 'Doc' }).expect(403);
    await as(app, priya).delete(`${labelsUrl()}/${docs.id}`).expect(403);
    await as(app, ava).patch(`${labelsUrl()}/${docs.id}`).send({ name: 'Doc' }).expect(200);
    await as(app, ava).delete(`${labelsUrl()}/${docs.id}`).expect(204);
  });
});

describe('GET /activity', () => {
  it('returns the feed newest first, filterable by project', async () => {
    const res = await as(app, priya)
      .get(`/api/workspaces/${ws}/activity`)
      .query({ projectId: api, limit: 10 })
      .expect(200);
    const page = res.body as Paginated<ActivityItem>;
    expect(page.items.map((a) => [a.type, a.data.key ?? a.data.name])).toEqual([
      ['TASK_CREATED', 'API-2'],
      ['TASK_CREATED', 'API-1'],
      ['PROJECT_CREATED', 'API'],
    ]);
    expect(page.items[0]?.actor).toEqual({ id: ava.id, name: 'Ava', avatarUrl: null });
  });

  it('orders by time even for backdated rows, paging each entry once', async () => {
    const prisma = getTestPrisma();
    // Inserted newest-first, so id order is the reverse of time order.
    for (const daysAgo of [1, 2, 3]) {
      await prisma.activity.create({
        data: {
          workspaceId: ws,
          actorId: ava.id,
          type: 'MEMBER_JOINED',
          data: { daysAgo },
          createdAt: new Date(Date.now() - daysAgo * 86_400_000),
        },
      });
    }
    const all = await fetchAll(async (cursor) => {
      const res = await as(app, ava)
        .get(`/api/workspaces/${ws}/activity`)
        .query({ limit: 2, ...(cursor && { cursor }) })
        .expect(200);
      return res.body as Paginated<ActivityItem>;
    });
    const times = all.map((a) => a.createdAt);
    expect(times).toEqual([...times].sort().reverse());
    expect(new Set(all.map((a) => a.id)).size).toBe(all.length);
    expect(all.filter((a) => a.type === 'MEMBER_JOINED').map((a) => a.data.daysAgo)).toEqual([
      1, 2, 3,
    ]);
  });
});
