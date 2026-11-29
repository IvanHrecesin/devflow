import type { ApiErrorBody, LabelResponse, TaskDetail, TaskResponse } from '@devflow/shared';
import type { Express } from 'express';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createProject, createTask } from '../helpers/content.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import { addMember, as, createWorkspace, signUp, type TestUser } from '../helpers/workspaces.js';

const prisma = getTestPrisma();
let app: Express;
let ws: string;
let projectId: string;
let owner: TestUser;
let member: TestUser;
let other: TestUser;

beforeEach(async () => {
  await resetDatabase();
  app = createTestApp();
  owner = await signUp(app, 'Ava');
  member = await signUp(app, 'Priya');
  other = await signUp(app, 'Sofia');
  ws = (await createWorkspace(app, owner)).id;
  await addMember(ws, member, 'MEMBER');
  await addMember(ws, other, 'MEMBER');
  projectId = (await createProject(app, owner, ws)).id;
});

afterAll(async () => {
  await disconnectTestPrisma();
});

const url = (path = '') => `/api/workspaces/${ws}/tasks${path}`;
const taskOf = (body: unknown) => (body as TaskResponse).task;

async function label(name: string, color = '#6366f1') {
  const res = await as(app, owner)
    .post(`/api/workspaces/${ws}/labels`)
    .send({ name, color })
    .expect(201);
  return (res.body as LabelResponse).label;
}

describe('creating tasks', () => {
  it('numbers tasks per project and returns the full task', async () => {
    const bug = await label('Bug', '#EF4444');
    const res = await as(app, member)
      .post(url())
      .send({
        projectId,
        title: '  Fix login  ',
        description: 'Steps…',
        priority: 'HIGH',
        assigneeId: other.id,
        dueDate: '2027-01-31',
        estimate: 3,
        labelIds: [bug.id],
      })
      .expect(201);
    expect(taskOf(res.body)).toMatchObject({
      key: 'WEB-1',
      number: 1,
      title: 'Fix login',
      description: 'Steps…',
      status: 'TODO',
      priority: 'HIGH',
      assignee: { id: other.id, name: 'Sofia' },
      reporter: { id: member.id, name: 'Priya' },
      dueDate: '2027-01-31',
      estimate: 3,
      labels: [{ id: bug.id, name: 'Bug', color: '#ef4444' }],
      commentCount: 0,
      completedAt: null,
      project: { id: projectId, key: 'WEB', name: 'Website', archived: false },
    });

    const second = await createTask(app, member, ws, { projectId });
    expect(second.key).toBe('WEB-2');
    const other_ = await createProject(app, owner, ws, { key: 'API', name: 'API' });
    expect((await createTask(app, owner, ws, { projectId: other_.id })).key).toBe('API-1');
  });

  it('hands out unique numbers to concurrent creates', async () => {
    const created = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        createTask(app, owner, ws, { projectId, title: `T${i}` }),
      ),
    );
    expect(new Set(created.map((t) => t.number)).size).toBe(8);
    expect(new Set(created.map((t) => t.position)).size).toBe(8);
    const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
    expect(project.taskCounter).toBe(8);
  });

  it('logs the creation and notifies the assignee (not a self-assignment)', async () => {
    await createTask(app, member, ws, { projectId, assigneeId: other.id });
    await createTask(app, member, ws, { projectId, assigneeId: member.id });
    const notes = await prisma.notification.findMany();
    expect(notes.map((n) => [n.type, n.userId, n.actorId])).toEqual([
      ['TASK_ASSIGNED', other.id, member.id],
    ]);
    expect(await prisma.activity.count({ where: { type: 'TASK_CREATED' } })).toBe(2);
  });

  it('sets completedAt when created as done', async () => {
    const task = await createTask(app, owner, ws, { projectId, status: 'DONE' });
    expect(task.completedAt).not.toBeNull();
  });

  it.each([
    ['an assignee outside the workspace', 'assigneeId'],
    ['a label of another workspace', 'labelIds'],
    ['a project of another workspace', 'projectId'],
  ])('rejects %s', async (_label, field) => {
    const leo = await signUp(app, 'Leo');
    const foreignWs = (await createWorkspace(app, leo, 'Northwind')).id;
    const foreignProject = await createProject(app, leo, foreignWs, { key: 'NW' });
    const foreignLabel = (
      (
        await as(app, leo)
          .post(`/api/workspaces/${foreignWs}/labels`)
          .send({ name: 'X', color: '#000000' })
      ).body as LabelResponse
    ).label;

    const body = {
      projectId,
      title: 'x',
      ...(field === 'assigneeId' && { assigneeId: leo.id }),
      ...(field === 'labelIds' && { labelIds: [foreignLabel.id] }),
      ...(field === 'projectId' && { projectId: foreignProject.id }),
    };
    const res = await as(app, owner).post(url()).send(body);
    expect(res.status).toBe(field === 'projectId' ? 404 : 400);
    expect(await prisma.task.count({ where: { workspaceId: ws } })).toBe(0);
  });

  it('validates fields', async () => {
    const res = await as(app, owner)
      .post(url())
      .send({ projectId, title: '', priority: 'MEGA', estimate: -1, dueDate: '2027-02-30' })
      .expect(400);
    const paths = ((res.body as ApiErrorBody).error.details as { path: string }[]).map(
      (d) => d.path,
    );
    expect(paths).toEqual(['body.title', 'body.priority', 'body.dueDate', 'body.estimate']);
  });
});

describe('updating tasks', () => {
  let task: TaskDetail;
  beforeEach(async () => {
    task = await createTask(app, member, ws, { projectId, title: 'Draft', assigneeId: member.id });
  });

  it('records each changed field once, and nothing for a no-op', async () => {
    const bug = await label('Bug');
    await as(app, other)
      .patch(url(`/${task.id}`))
      .send({ title: 'Final', priority: 'URGENT', assigneeId: other.id, labelIds: [bug.id] })
      .expect(200);
    await as(app, other)
      .patch(url(`/${task.id}`))
      .send({ title: 'Final' })
      .expect(200);

    const updates = await prisma.activity.findMany({ where: { type: 'TASK_UPDATED' } });
    expect(updates).toHaveLength(1);
    expect(updates[0]?.data).toEqual({
      key: 'WEB-1',
      changes: {
        title: { from: 'Draft', to: 'Final' },
        priority: { from: 'NONE', to: 'URGENT' },
        assignee: { from: { id: member.id, name: 'Priya' }, to: { id: other.id, name: 'Sofia' } },
        labels: { from: [], to: ['Bug'] },
      },
    });
    // Sofia assigned herself: no notification for that.
    expect(await prisma.notification.count({ where: { type: 'TASK_ASSIGNED' } })).toBe(0);
  });

  it('clears nullable fields', async () => {
    await as(app, owner)
      .patch(url(`/${task.id}`))
      .send({ dueDate: '2027-01-01', estimate: 5 })
      .expect(200);
    const res = await as(app, owner)
      .patch(url(`/${task.id}`))
      .send({ assigneeId: null, dueDate: null, estimate: null, description: null })
      .expect(200);
    expect(taskOf(res.body)).toMatchObject({
      assignee: null,
      dueDate: null,
      estimate: null,
      description: null,
    });
  });

  it('moves a task to the end of its new column on a status change', async () => {
    const done1 = await createTask(app, owner, ws, { projectId, status: 'DONE' });
    const res = await as(app, owner)
      .patch(url(`/${task.id}`))
      .send({ status: 'DONE' })
      .expect(200);
    const moved = taskOf(res.body);
    expect(moved.position > done1.position).toBe(true);
    expect(moved.completedAt).not.toBeNull();

    const back = await as(app, owner)
      .patch(url(`/${task.id}`))
      .send({ status: 'TODO' })
      .expect(200);
    expect(taskOf(back.body).completedAt).toBeNull();

    const moves = await prisma.activity.findMany({
      where: { type: 'TASK_MOVED' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    expect(moves.map((m) => m.data)).toEqual([
      { key: 'WEB-1', from: 'TODO', to: 'DONE' },
      { key: 'WEB-1', from: 'DONE', to: 'TODO' },
    ]);
    // Priya (assignee and reporter) hears about it once per change.
    const notes = await prisma.notification.findMany({
      where: { type: 'TASK_STATUS_CHANGED' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    expect(notes.map((n) => n.userId)).toEqual([member.id, member.id]);
  });

  it('notifies a newly assigned person', async () => {
    await as(app, owner)
      .patch(url(`/${task.id}`))
      .send({ assigneeId: other.id })
      .expect(200);
    const note = await prisma.notification.findFirstOrThrow({ where: { type: 'TASK_ASSIGNED' } });
    expect(note).toMatchObject({ userId: other.id, actorId: owner.id, taskId: task.id });
  });
});

describe('deleting tasks', () => {
  it('is allowed for the reporter and admins, and keeps a feed entry', async () => {
    const task = await createTask(app, member, ws, { projectId });
    await as(app, other)
      .delete(url(`/${task.id}`))
      .expect(403);
    await as(app, member)
      .delete(url(`/${task.id}`))
      .expect(204);
    await as(app, member)
      .get(url(`/${task.id}`))
      .expect(404);

    const another = await createTask(app, member, ws, { projectId });
    await as(app, owner)
      .delete(url(`/${another.id}`))
      .expect(204);

    const feed = await prisma.activity.findMany({ orderBy: { id: 'asc' } });
    const deleted = feed.filter((a) => a.type === 'TASK_DELETED');
    expect(deleted.map((a) => a.data)).toEqual([
      { key: 'WEB-1', title: 'A task' },
      { key: 'WEB-2', title: 'A task' },
    ]);
    // Earlier entries survive the task, detached from it.
    expect(feed.filter((a) => a.type === 'TASK_CREATED').map((a) => a.taskId)).toEqual([
      null,
      null,
    ]);
  });
});
