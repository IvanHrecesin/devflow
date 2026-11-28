import type { CommentItem, CommentResponse, Paginated, TaskDetail } from '@devflow/shared';
import type { Express } from 'express';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { createProject, createTask, fetchAll } from '../helpers/content.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import { addMember, as, createWorkspace, signUp, type TestUser } from '../helpers/workspaces.js';

const prisma = getTestPrisma();
let app: Express;
let ws: string;
let projectId: string;
let task: TaskDetail;
let owner: TestUser;
let reporter: TestUser;
let assignee: TestUser;
let bystander: TestUser;

beforeEach(async () => {
  await resetDatabase();
  app = createTestApp();
  owner = await signUp(app, 'Ava');
  reporter = await signUp(app, 'Priya');
  assignee = await signUp(app, 'Sofia');
  bystander = await signUp(app, 'Marcus');
  ws = (await createWorkspace(app, owner)).id;
  for (const u of [reporter, assignee, bystander]) await addMember(ws, u, 'MEMBER');
  projectId = (await createProject(app, owner, ws)).id;
  task = await createTask(app, reporter, ws, { projectId, assigneeId: assignee.id });
  await prisma.notification.deleteMany(); // ignore the assignment notification
});

afterAll(async () => {
  await disconnectTestPrisma();
});

const url = (path = '') => `/api/workspaces/${ws}/tasks/${task.id}/comments${path}`;

async function comment(user: TestUser, body: string): Promise<CommentItem> {
  const res = await as(app, user).post(url()).send({ body }).expect(201);
  return (res.body as CommentResponse).comment;
}

describe('comments', () => {
  it('are created by any member, logged, and notify the assignee and reporter', async () => {
    const created = await comment(bystander, '  Looks good, but see the edge case.  ');
    expect(created).toMatchObject({
      taskId: task.id,
      body: 'Looks good, but see the edge case.',
      author: { id: bystander.id, name: 'Marcus' },
      editedAt: null,
    });

    const activity = await prisma.activity.findFirstOrThrow({ where: { type: 'COMMENT_ADDED' } });
    expect(activity.data).toEqual({
      key: 'WEB-1',
      commentId: created.id,
      excerpt: 'Looks good, but see the edge case.',
    });
    const notes = await prisma.notification.findMany({ orderBy: { userId: 'asc' } });
    expect(notes.map((n) => n.userId).sort()).toEqual([reporter.id, assignee.id].sort());
    expect(notes.every((n) => n.type === 'TASK_COMMENTED' && n.taskId === task.id)).toBe(true);

    const detail = await as(app, owner).get(`/api/workspaces/${ws}/tasks/${task.id}`).expect(200);
    expect((detail.body as { task: TaskDetail }).task.commentCount).toBe(1);
  });

  it('do not notify the commenter about their own comment', async () => {
    await comment(assignee, 'On it.');
    const notes = await prisma.notification.findMany();
    expect(notes.map((n) => n.userId)).toEqual([reporter.id]);
  });

  it('truncate long excerpts in the feed', async () => {
    await comment(owner, 'x'.repeat(500));
    const activity = await prisma.activity.findFirstOrThrow({ where: { type: 'COMMENT_ADDED' } });
    expect((activity.data as { excerpt: string }).excerpt).toHaveLength(140);
  });

  it('list oldest first, paginated', async () => {
    for (const body of ['one', 'two', 'three']) await comment(owner, body);
    const all = await fetchAll(async (cursor) => {
      const res = await as(app, bystander)
        .get(url())
        .query({ limit: 2, ...(cursor && { cursor }) })
        .expect(200);
      return res.body as Paginated<CommentItem>;
    });
    expect(all.map((c) => c.body)).toEqual(['one', 'two', 'three']);
  });

  it('can be edited only by their author', async () => {
    const created = await comment(reporter, 'Draft');
    await as(app, owner)
      .patch(url(`/${created.id}`))
      .send({ body: 'Hijacked' })
      .expect(403);
    const res = await as(app, reporter)
      .patch(url(`/${created.id}`))
      .send({ body: 'Final' })
      .expect(200);
    expect((res.body as CommentResponse).comment).toMatchObject({ body: 'Final' });
    expect((res.body as CommentResponse).comment.editedAt).not.toBeNull();
  });

  it('can be deleted by their author or an admin, not by other members', async () => {
    const first = await comment(reporter, 'Mine');
    const second = await comment(reporter, 'Also mine');
    await as(app, bystander)
      .delete(url(`/${first.id}`))
      .expect(403);
    await as(app, reporter)
      .delete(url(`/${first.id}`))
      .expect(204);
    await as(app, owner)
      .delete(url(`/${second.id}`))
      .expect(204);
    expect(await prisma.comment.count()).toBe(0);
  });

  it('are read-only on archived projects', async () => {
    const created = await comment(reporter, 'Before archiving');
    await as(app, owner).post(`/api/workspaces/${ws}/projects/${projectId}/archive`).expect(200);
    await as(app, reporter).post(url()).send({ body: 'x' }).expect(409);
    await as(app, reporter)
      .patch(url(`/${created.id}`))
      .send({ body: 'x' })
      .expect(409);
    await as(app, reporter)
      .delete(url(`/${created.id}`))
      .expect(409);
    await as(app, reporter).get(url()).expect(200);
  });

  it('validate the body and the ids', async () => {
    await as(app, owner).post(url()).send({ body: '   ' }).expect(400);
    await as(app, owner)
      .post(url())
      .send({ body: 'x'.repeat(10_001) })
      .expect(400);
    await as(app, owner)
      .post(`/api/workspaces/${ws}/tasks/01936f6e-7b1a-7c00-8000-000000000000/comments`)
      .send({ body: 'x' })
      .expect(404);
    await as(app, owner)
      .patch(url('/01936f6e-7b1a-7c00-8000-000000000000'))
      .send({ body: 'x' })
      .expect(404);
  });
});
