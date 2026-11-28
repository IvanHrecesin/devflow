import type {
  ApiErrorBody,
  Paginated,
  ProjectItem,
  ProjectMemberItem,
  ProjectResponse,
} from '@devflow/shared';
import type { Express } from 'express';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createProject, createTask, fetchAll } from '../helpers/content.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import { addMember, as, createWorkspace, signUp, type TestUser } from '../helpers/workspaces.js';

const prisma = getTestPrisma();
let app: Express;
let ws: string;
let owner: TestUser;
let admin: TestUser;
let member: TestUser;
let other: TestUser;

beforeEach(async () => {
  await resetDatabase();
  app = createTestApp();
  owner = await signUp(app, 'Ava');
  admin = await signUp(app, 'Marcus');
  member = await signUp(app, 'Priya');
  other = await signUp(app, 'Sofia');
  ws = (await createWorkspace(app, owner)).id;
  await addMember(ws, admin, 'ADMIN');
  await addMember(ws, member, 'MEMBER');
  await addMember(ws, other, 'MEMBER');
});

afterAll(async () => {
  await disconnectTestPrisma();
});

const url = (path = '') => `/api/workspaces/${ws}/projects${path}`;
const codeOf = (body: unknown) => (body as ApiErrorBody).error.code;

describe('creating projects', () => {
  it('lets any member create one, joins them to it and logs it', async () => {
    const res = await as(app, member)
      .post(url())
      .send({
        key: 'web',
        name: 'Website',
        description: 'Marketing site',
        startDate: '2026-12-01',
        targetDate: '2027-01-15',
        memberIds: [other.id],
      })
      .expect(201);
    const { project } = res.body as ProjectResponse;
    expect(project).toMatchObject({
      key: 'WEB',
      name: 'Website',
      status: 'ACTIVE',
      startDate: '2026-12-01',
      targetDate: '2027-01-15',
      archivedAt: null,
      memberCount: 2,
      isMember: true,
      createdBy: { id: member.id, name: 'Priya' },
      taskCounts: { total: 0, done: 0, overdue: 0 },
    });
    const activity = await prisma.activity.findFirstOrThrow({ where: { type: 'PROJECT_CREATED' } });
    expect(activity).toMatchObject({ projectId: project.id, actorId: member.id });
  });

  it('rejects a duplicate key, bad dates and non-member team members', async () => {
    await createProject(app, owner, ws, { key: 'WEB' });
    expect(codeOf((await as(app, owner).post(url()).send({ key: 'WEB', name: 'X' })).body)).toBe(
      'CONFLICT',
    );

    const dates = await as(app, owner)
      .post(url())
      .send({ key: 'API', name: 'API', startDate: '2027-02-01', targetDate: '2027-01-01' })
      .expect(400);
    expect((dates.body as ApiErrorBody).error.details).toEqual([
      { path: 'body.targetDate', message: 'Target date must not be before the start date.' },
    ]);

    const outsider = await signUp(app, 'Leo');
    await as(app, owner)
      .post(url())
      .send({ key: 'MOB', name: 'Mobile', memberIds: [outsider.id] })
      .expect(400);
    expect(await prisma.project.count()).toBe(1);
  });
});

describe('listing projects', () => {
  it('pages by name, hides archived ones by default and counts tasks', async () => {
    const names = ['Delta', 'Alpha', 'Echo', 'Charlie', 'Bravo'];
    const created: ProjectItem[] = [];
    for (const [i, name] of names.entries()) {
      created.push(await createProject(app, owner, ws, { key: `P${i}X`, name }));
    }
    const alpha = created[1];
    if (!alpha) throw new Error('setup');
    await createTask(app, owner, ws, { projectId: alpha.id, status: 'DONE' });
    await createTask(app, owner, ws, { projectId: alpha.id, dueDate: '2020-01-01' });
    await createTask(app, owner, ws, {
      projectId: alpha.id,
      status: 'DONE',
      dueDate: '2020-01-01',
    });
    await as(app, owner)
      .post(url(`/${created[2]?.id ?? ''}/archive`))
      .expect(200);

    const items = await fetchAll(async (cursor) => {
      const res = await as(app, member).get(url()).query({ limit: 2, cursor }).expect(200);
      return res.body as Paginated<ProjectItem>;
    });
    expect(items.map((p) => p.name)).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta']);
    expect(items[0]?.taskCounts).toEqual({ total: 3, done: 2, overdue: 1 });
    expect(items[0]?.isMember).toBe(false); // Priya is not on the team

    const archived = await as(app, member).get(url()).query({ archived: 'true' }).expect(200);
    expect((archived.body as Paginated<ProjectItem>).items.map((p) => p.name)).toEqual(['Echo']);
  });
});

describe('editing projects', () => {
  it('is allowed for admins and the project team, not other members', async () => {
    const project = await createProject(app, member, ws);
    await as(app, other)
      .patch(url(`/${project.id}`))
      .send({ name: 'Nope' })
      .expect(403);
    await as(app, member)
      .patch(url(`/${project.id}`))
      .send({ name: 'Site' })
      .expect(200);
    const res = await as(app, admin)
      .patch(url(`/${project.id}`))
      .send({ status: 'ON_HOLD', description: 'Paused' })
      .expect(200);
    expect((res.body as ProjectResponse).project).toMatchObject({
      name: 'Site',
      status: 'ON_HOLD',
      description: 'Paused',
    });
  });

  it('records what changed, without the text of long fields', async () => {
    const project = await createProject(app, owner, ws, { description: 'Old' });
    await as(app, owner)
      .patch(url(`/${project.id}`))
      .send({ name: 'Website v2', description: 'New', status: 'ACTIVE' })
      .expect(200);
    const activity = await prisma.activity.findFirstOrThrow({ where: { type: 'PROJECT_UPDATED' } });
    expect(activity.data).toEqual({
      changes: {
        name: { from: 'Website', to: 'Website v2' },
        description: { from: null, to: null },
      },
    });
  });

  it('checks the date order against the stored dates', async () => {
    const project = await createProject(app, owner, ws, { startDate: '2027-03-01' });
    await as(app, owner)
      .patch(url(`/${project.id}`))
      .send({ targetDate: '2027-02-01' })
      .expect(400);
  });

  it('does not allow changing the key', async () => {
    const project = await createProject(app, owner, ws);
    await as(app, owner)
      .patch(url(`/${project.id}`))
      .send({ key: 'NEW' })
      .expect(400);
  });
});

describe('archiving', () => {
  it('is admin-only, makes the project read-only and is reversible', async () => {
    const project = await createProject(app, member, ws);
    const task = await createTask(app, member, ws, { projectId: project.id });

    await as(app, member)
      .post(url(`/${project.id}/archive`))
      .expect(403);
    const res = await as(app, admin)
      .post(url(`/${project.id}/archive`))
      .expect(200);
    expect((res.body as ProjectResponse).project.archivedAt).not.toBeNull();

    const tasksUrl = `/api/workspaces/${ws}/tasks`;
    const blocked = [
      await as(app, member)
        .patch(url(`/${project.id}`))
        .send({ name: 'x' }),
      await as(app, member).post(tasksUrl).send({ projectId: project.id, title: 'x' }),
      await as(app, member).patch(`${tasksUrl}/${task.id}`).send({ title: 'x' }),
      await as(app, member).post(`${tasksUrl}/${task.id}/move`).send({ status: 'DONE' }),
      await as(app, member).delete(`${tasksUrl}/${task.id}`),
    ];
    expect(blocked.map((r) => r.status)).toEqual([409, 409, 409, 409, 409]);

    await as(app, admin)
      .post(url(`/${project.id}/unarchive`))
      .expect(200);
    await as(app, member).patch(`${tasksUrl}/${task.id}`).send({ title: 'x' }).expect(200);
    const types = (await prisma.activity.findMany({ orderBy: { id: 'asc' } })).map((a) => a.type);
    expect(types).toEqual([
      'PROJECT_CREATED',
      'TASK_CREATED',
      'PROJECT_ARCHIVED',
      'PROJECT_UNARCHIVED',
      'TASK_UPDATED',
    ]);
  });
});

describe('project members', () => {
  it('can be listed, added by the team and removed, and anyone can leave', async () => {
    const project = await createProject(app, member, ws);
    const membersUrl = url(`/${project.id}/members`);

    await as(app, other).post(membersUrl).send({ userId: other.id }).expect(403);
    await as(app, member).post(membersUrl).send({ userId: other.id }).expect(204);
    await as(app, member).post(membersUrl).send({ userId: other.id }).expect(204); // idempotent

    const list = await as(app, owner).get(membersUrl).expect(200);
    expect((list.body as Paginated<ProjectMemberItem>).items.map((m) => m.name)).toEqual([
      'Priya',
      'Sofia',
    ]);

    await as(app, other).delete(`${membersUrl}/${other.id}`).expect(204); // leaves
    await as(app, other).delete(`${membersUrl}/${member.id}`).expect(403);
    await as(app, admin).delete(`${membersUrl}/${member.id}`).expect(204);
    await as(app, admin).delete(`${membersUrl}/${member.id}`).expect(404);
  });

  it('only accepts workspace members', async () => {
    const project = await createProject(app, owner, ws);
    const outsider = await signUp(app, 'Leo');
    await as(app, owner)
      .post(url(`/${project.id}/members`))
      .send({ userId: outsider.id })
      .expect(400);
  });
});
