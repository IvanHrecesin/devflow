import type {
  ApiErrorBody,
  MemberResponse,
  Paginated,
  Role,
  WorkspaceMemberItem,
} from '@devflow/shared';
import type { Express } from 'express';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createWorkspaceService } from '../../src/modules/workspaces/workspaces.service.js';
import { createTestApp, createTestDeps } from '../helpers/app.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import {
  addMember,
  as,
  createWorkspace,
  roleOf,
  signUp,
  type TestUser,
} from '../helpers/workspaces.js';

const prisma = getTestPrisma();
let app: Express;
let workspaceId: string;
let owner: TestUser;
let admin: TestUser;
let member: TestUser;
let member2: TestUser;

beforeEach(async () => {
  await resetDatabase();
  app = createTestApp();
  owner = await signUp(app, 'Ava');
  admin = await signUp(app, 'Marcus');
  member = await signUp(app, 'Priya');
  member2 = await signUp(app, 'Sofia');
  workspaceId = (await createWorkspace(app, owner)).id;
  await addMember(workspaceId, admin, 'ADMIN');
  await addMember(workspaceId, member, 'MEMBER');
  await addMember(workspaceId, member2, 'MEMBER');
});

afterAll(async () => {
  await disconnectTestPrisma();
});

const membersUrl = () => `/api/workspaces/${workspaceId}/members`;
const memberUrl = (user: TestUser) => `${membersUrl()}/${user.id}`;

function setRole(actor: TestUser, target: TestUser, role: Role) {
  return as(app, actor).patch(memberUrl(target)).send({ role });
}

describe('GET /members', () => {
  it('lists members in join order, paginated, to any member', async () => {
    const first = await as(app, member).get(`${membersUrl()}?limit=3`).expect(200);
    const page1 = first.body as Paginated<WorkspaceMemberItem>;
    expect(page1.items.map((m) => [m.name, m.role])).toEqual([
      ['Ava', 'OWNER'],
      ['Marcus', 'ADMIN'],
      ['Priya', 'MEMBER'],
    ]);
    expect(page1.items[0]).toMatchObject({ userId: owner.id, email: 'ava@example.com' });
    expect(JSON.stringify(page1)).not.toMatch(/password/i);

    const second = await as(app, member)
      .get(`${membersUrl()}?limit=3&cursor=${page1.nextCursor ?? ''}`)
      .expect(200);
    const page2 = second.body as Paginated<WorkspaceMemberItem>;
    expect(page2.items.map((m) => m.name)).toEqual(['Sofia']);
    expect(page2.nextCursor).toBeNull();
  });
});

describe('PATCH /members/:userId (role changes)', () => {
  it('lets the owner promote a member and records the change', async () => {
    const res = await setRole(owner, member, 'ADMIN').expect(200);
    expect((res.body as MemberResponse).member).toMatchObject({ userId: member.id, role: 'ADMIN' });

    const activity = await prisma.activity.findFirstOrThrow({
      where: { workspaceId, type: 'MEMBER_ROLE_CHANGED' },
    });
    expect(activity.actorId).toBe(owner.id);
    expect(activity.data).toMatchObject({ userId: member.id, from: 'MEMBER', to: 'ADMIN' });
  });

  it('lets the owner make another owner', async () => {
    await setRole(owner, admin, 'OWNER').expect(200);
    expect(await roleOf(workspaceId, admin)).toBe('OWNER');
  });

  it('lets an admin promote a member to admin, but not to owner', async () => {
    await setRole(admin, member, 'ADMIN').expect(200);
    await setRole(admin, member2, 'OWNER').expect(403);
    expect(await roleOf(workspaceId, member2)).toBe('MEMBER');
  });

  it.each<[string, () => TestUser, () => TestUser, Role]>([
    ['an admin demoting the owner', () => admin, () => owner, 'MEMBER'],
    ['a member promoting a member', () => member, () => member2, 'ADMIN'],
    ['a member promoting themselves', () => member, () => member, 'ADMIN'],
    ['an admin promoting themselves', () => admin, () => admin, 'OWNER'],
  ])('forbids %s', async (_label, actor, target, role) => {
    const before = await roleOf(workspaceId, target());
    const res = await setRole(actor(), target(), role).expect(403);
    expect((res.body as ApiErrorBody).error.code).toBe('FORBIDDEN');
    expect(await roleOf(workspaceId, target())).toBe(before);
  });

  it('forbids an admin from changing another admin', async () => {
    await setRole(owner, member, 'ADMIN').expect(200);
    await setRole(admin, member, 'MEMBER').expect(403);
    expect(await roleOf(workspaceId, member)).toBe('ADMIN');
  });

  it('lets anyone step down', async () => {
    await setRole(admin, admin, 'MEMBER').expect(200);
    expect(await roleOf(workspaceId, admin)).toBe('MEMBER');
  });

  it('never leaves the workspace without an owner', async () => {
    const res = await setRole(owner, owner, 'ADMIN').expect(409);
    expect((res.body as ApiErrorBody).error.message).toMatch(/at least one owner/);

    await setRole(owner, admin, 'OWNER').expect(200);
    await setRole(owner, owner, 'ADMIN').expect(200);
    expect(await roleOf(workspaceId, owner)).toBe('ADMIN');
  });

  it('returns 404 for someone outside the workspace', async () => {
    const outsider = await signUp(app, 'Leo');
    await setRole(owner, outsider, 'ADMIN').expect(404);
  });

  it('is a no-op when the role is unchanged', async () => {
    await setRole(owner, member, 'MEMBER').expect(200);
    expect(await prisma.activity.count({ where: { type: 'MEMBER_ROLE_CHANGED' } })).toBe(0);
  });
});

describe('DELETE /members/:userId', () => {
  it('removes a member and everything that granted them access, keeping their work', async () => {
    const project = await prisma.project.create({
      data: { workspaceId, key: 'WEB', name: 'Website', createdById: owner.id },
    });
    await prisma.projectMember.create({ data: { projectId: project.id, userId: member.id } });
    const task = await prisma.task.create({
      data: {
        workspaceId,
        projectId: project.id,
        number: 1,
        title: 'Ship it',
        position: 'a0',
        reporterId: member.id,
        assigneeId: member.id,
      },
    });
    await prisma.notification.create({
      data: { userId: member.id, workspaceId, type: 'TASK_ASSIGNED', taskId: task.id },
    });

    await as(app, admin).delete(memberUrl(member)).expect(204);

    expect(await roleOf(workspaceId, member)).toBeUndefined();
    expect(await prisma.projectMember.count()).toBe(0);
    expect(await prisma.notification.count({ where: { userId: member.id } })).toBe(0);
    const after = await prisma.task.findUniqueOrThrow({ where: { id: task.id } });
    expect(after).toMatchObject({ assigneeId: null, reporterId: member.id });
    const activity = await prisma.activity.findFirstOrThrow({ where: { type: 'MEMBER_REMOVED' } });
    expect(activity.data).toMatchObject({ userId: member.id, left: false });

    // Access ends immediately.
    await as(app, member).get(`/api/workspaces/${workspaceId}`).expect(404);
  });

  it('lets a member leave', async () => {
    await as(app, member).delete(memberUrl(member)).expect(204);
    const activity = await prisma.activity.findFirstOrThrow({ where: { type: 'MEMBER_REMOVED' } });
    expect(activity.data).toMatchObject({ left: true });
  });

  it.each<[string, () => TestUser, () => TestUser]>([
    ['an admin removing the owner', () => admin, () => owner],
    ['a member removing a member', () => member, () => member2],
    ['a member removing an admin', () => member, () => admin],
  ])('forbids %s', async (_label, actor, target) => {
    await as(app, actor()).delete(memberUrl(target())).expect(403);
    expect(await roleOf(workspaceId, target())).toBeDefined();
  });

  it('stops the last owner from leaving', async () => {
    await as(app, owner).delete(memberUrl(owner)).expect(409);
    await setRole(owner, admin, 'OWNER').expect(200);
    await as(app, owner).delete(memberUrl(owner)).expect(204);
  });
});

describe('concurrent membership changes', () => {
  it('are serialised on the workspace row, so "keep one owner" sees committed data', async () => {
    await setRole(owner, admin, 'OWNER').expect(200);
    const service = createWorkspaceService(createTestDeps());
    let finished = false;
    let pending!: Promise<unknown>;

    await prisma.$transaction(async (tx) => {
      // Hold the lock the service takes, as a concurrent change would.
      await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id = ${workspaceId}::uuid FOR UPDATE`;
      pending = service
        .changeRole({ workspaceId, userId: owner.id, role: 'OWNER' }, owner.id, 'ADMIN')
        .finally(() => (finished = true));
      pending.catch(() => undefined); // asserted below, after the lock is released

      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(finished).toBe(false); // blocked behind our lock

      // Meanwhile the other owner steps down; this commits first.
      await tx.workspaceMember.update({
        where: { workspaceId_userId: { workspaceId, userId: admin.id } },
        data: { role: 'ADMIN' },
      });
    });

    // Unblocked, the demotion must now see that Ava is the last owner.
    await expect(pending).rejects.toMatchObject({ status: 409 });
    expect(await prisma.workspaceMember.count({ where: { workspaceId, role: 'OWNER' } })).toBe(1);
  });
});
