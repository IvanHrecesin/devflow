import type { ApiErrorBody, TaskDetail, TaskResponse, TaskStatus } from '@devflow/shared';
import type { Express } from 'express';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MAX_POSITION_LENGTH } from '../../src/modules/tasks/ordering.js';
import { createTaskService } from '../../src/modules/tasks/tasks.service.js';
import { createTestApp, createTestDeps } from '../helpers/app.js';
import { column, createProject, createTask } from '../helpers/content.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import { as, createWorkspace, signUp, type TestUser } from '../helpers/workspaces.js';

const prisma = getTestPrisma();
let app: Express;
let ws: string;
let projectId: string;
let ava: TestUser;
let todo: TaskDetail[];

beforeEach(async () => {
  await resetDatabase();
  app = createTestApp();
  ava = await signUp(app, 'Ava');
  ws = (await createWorkspace(app, ava)).id;
  projectId = (await createProject(app, ava, ws)).id;
  todo = [];
  for (let i = 0; i < 4; i++) todo.push(await createTask(app, ava, ws, { projectId }));
});

afterAll(async () => {
  await disconnectTestPrisma();
});

const keys = (status: TaskStatus) => column(app, ava, ws, projectId, status);
const t = (i: number) => {
  const task = todo[i];
  if (!task) throw new Error(`no task ${i}`);
  return task;
};

function move(task: TaskDetail, body: Record<string, unknown>) {
  return as(app, ava).post(`/api/workspaces/${ws}/tasks/${task.id}/move`).send(body);
}

describe('POST /tasks/:id/move', () => {
  it('appends new tasks to the bottom of their column', async () => {
    expect(await keys('TODO')).toEqual(['WEB-1', 'WEB-2', 'WEB-3', 'WEB-4']);
  });

  it('reorders within a column, after a given task or to the top', async () => {
    await move(t(3), { status: 'TODO', afterTaskId: t(0).id }).expect(200);
    expect(await keys('TODO')).toEqual(['WEB-1', 'WEB-4', 'WEB-2', 'WEB-3']);

    await move(t(2), { status: 'TODO', afterTaskId: null }).expect(200);
    expect(await keys('TODO')).toEqual(['WEB-3', 'WEB-1', 'WEB-4', 'WEB-2']);
  });

  it('places before a given task, or at the bottom', async () => {
    await move(t(0), { status: 'TODO', beforeTaskId: t(3).id }).expect(200);
    expect(await keys('TODO')).toEqual(['WEB-2', 'WEB-3', 'WEB-1', 'WEB-4']);

    await move(t(1), { status: 'TODO' }).expect(200);
    expect(await keys('TODO')).toEqual(['WEB-3', 'WEB-1', 'WEB-4', 'WEB-2']);
  });

  it('moves between columns and logs only status changes', async () => {
    const res = await move(t(1), { status: 'IN_PROGRESS' }).expect(200);
    expect((res.body as TaskResponse).task.status).toBe('IN_PROGRESS');
    await move(t(2), { status: 'IN_PROGRESS', afterTaskId: null }).expect(200);
    await move(t(2), { status: 'IN_PROGRESS', afterTaskId: t(1).id }).expect(200); // reorder only

    expect(await keys('TODO')).toEqual(['WEB-1', 'WEB-4']);
    expect(await keys('IN_PROGRESS')).toEqual(['WEB-2', 'WEB-3']);
    expect(await prisma.activity.count({ where: { type: 'TASK_MOVED' } })).toBe(2);
  });

  it('answers 409 when the anchor is no longer in the target column', async () => {
    await move(t(1), { status: 'DONE' }).expect(200);
    const res = await move(t(0), { status: 'TODO', afterTaskId: t(1).id }).expect(409);
    expect((res.body as ApiErrorBody).error.message).toMatch(/board has changed/);
    expect(await keys('TODO')).toEqual(['WEB-1', 'WEB-3', 'WEB-4']);
  });

  it('rejects anchoring a task to itself and unknown tasks', async () => {
    await move(t(0), { status: 'TODO', afterTaskId: t(0).id }).expect(400);
    await as(app, ava)
      .post(`/api/workspaces/${ws}/tasks/01936f6e-7b1a-7c00-8000-000000000000/move`)
      .send({ status: 'TODO' })
      .expect(404);
  });

  it('gives distinct slots to two moves into the same gap from a stale view', async () => {
    // Both clients saw WEB-1 followed by WEB-2 and drop a task between them.
    await move(t(2), { status: 'TODO', afterTaskId: t(0).id, beforeTaskId: t(1).id }).expect(200);
    await move(t(3), { status: 'TODO', afterTaskId: t(0).id, beforeTaskId: t(1).id }).expect(200);
    expect(await keys('TODO')).toEqual(['WEB-1', 'WEB-4', 'WEB-3', 'WEB-2']);
  });

  it('serialises concurrent moves on the project row', async () => {
    const service = createTaskService(createTestDeps());
    const membership = { workspaceId: ws, userId: ava.id, role: 'OWNER' as const };
    let finished = false;
    let pending!: Promise<unknown>;

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
      pending = service
        .move(membership, t(3).id, { status: 'TODO', afterTaskId: t(0).id })
        .finally(() => (finished = true));
      pending.catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(finished).toBe(false); // waiting for our lock
    });
    await pending;
    expect(await keys('TODO')).toEqual(['WEB-1', 'WEB-4', 'WEB-2', 'WEB-3']);
  });

  it('re-spaces a column once a new key would be too long, keeping the order', async () => {
    // Splitting the same gap adds ~0.2 characters per insert, so reaching the
    // limit takes hundreds of moves; start from long neighbours instead.
    const long = `a0${'V'.repeat(MAX_POSITION_LENGTH - 2)}`;
    await prisma.task.update({ where: { id: t(0).id }, data: { position: long } });
    await prisma.task.update({ where: { id: t(1).id }, data: { position: `${long}W` } });

    await move(t(3), { status: 'TODO', afterTaskId: t(0).id }).expect(200);

    expect(await keys('TODO')).toEqual(['WEB-1', 'WEB-4', 'WEB-2', 'WEB-3']);
    const rows = await prisma.task.findMany({ where: { projectId, status: 'TODO' } });
    expect(Math.max(...rows.map((r) => r.position.length))).toBeLessThanOrEqual(3);
  });
});
