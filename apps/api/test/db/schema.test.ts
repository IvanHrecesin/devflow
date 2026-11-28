import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { Prisma } from '../../src/lib/prisma.js';
import {
  countRowsInAllTables,
  disconnectTestPrisma,
  getTestPrisma,
  resetDatabase,
} from '../helpers/db.js';

const prisma = getTestPrisma();

async function createFixture() {
  const user = await prisma.user.create({
    data: { email: 'owner@example.com', name: 'Owner', passwordHash: 'x' },
  });
  const workspace = await prisma.workspace.create({
    data: {
      name: 'Test',
      slug: 'test',
      createdById: user.id,
      members: { create: { userId: user.id, role: 'OWNER' } },
    },
  });
  const project = await prisma.project.create({
    data: { workspaceId: workspace.id, key: 'TST', name: 'Test project', createdById: user.id },
  });
  return { user, workspace, project };
}

type Fixture = Awaited<ReturnType<typeof createFixture>>;

function taskData(f: Fixture, number: number, position: string, status = 'TODO' as const) {
  return {
    workspaceId: f.workspace.id,
    projectId: f.project.id,
    number,
    title: `Task ${number}`,
    status,
    position,
    reporterId: f.user.id,
  };
}

function expectUniqueViolation(error: unknown) {
  expect(error).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
  expect((error as Prisma.PrismaClientKnownRequestError).code).toBe('P2002');
}

beforeEach(async () => {
  await resetDatabase(prisma);
});

afterAll(async () => {
  await disconnectTestPrisma();
});

describe('task ordering', () => {
  // The local Alpine (musl) image sorts bytewise for every locale, so the
  // ordering test below would pass even without COLLATE "C". glibc/ICU servers
  // (Debian images, managed Postgres) would not — so assert the collation itself.
  it('stores positions with the byte-order "C" collation', async () => {
    const rows = await prisma.$queryRaw<{ collation_name: string | null }[]>`
      SELECT collation_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'Task' AND column_name = 'position'
    `;
    expect(rows).toEqual([{ collation_name: 'C' }]);
  });

  it('orders positions by byte value, matching fractional-indexing semantics', async () => {
    const f = await createFixture();
    // Keys before "a0" start with uppercase letters ("Zz", "Zy"…). A locale
    // collation would interleave upper- and lowercase and break the order.
    const middle = generateNKeysBetween(null, null, 3);
    const first = middle[0] ?? null;
    const before = generateKeyBetween(null, first);
    const evenEarlier = generateKeyBetween(null, before);
    const between = generateKeyBetween(middle[0] ?? null, middle[1] ?? null);
    const keys = [evenEarlier, before, ...middle, between];

    // Insert in shuffled order so the database, not insertion order, decides.
    for (const [i, key] of [...keys].reverse().entries()) {
      await prisma.task.create({ data: taskData(f, i + 1, key) });
    }

    const ordered = await prisma.task.findMany({
      where: { projectId: f.project.id, status: 'TODO' },
      orderBy: { position: 'asc' },
      select: { position: true },
    });
    const expected = [...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(ordered.map((t) => t.position)).toEqual(expected);
    expect(expected[0]).toMatch(/^[A-Z]/);
  });
});

describe('uniqueness', () => {
  it('allows a user to join a workspace only once', async () => {
    const f = await createFixture();
    await prisma.workspaceMember
      .create({ data: { workspaceId: f.workspace.id, userId: f.user.id } })
      .then(
        () => expect.unreachable(),
        (error: unknown) => expectUniqueViolation(error),
      );
  });

  it('keeps task numbers unique per project', async () => {
    const f = await createFixture();
    await prisma.task.create({ data: taskData(f, 1, 'a0') });
    await prisma.task.create({ data: taskData(f, 1, 'a1') }).then(
      () => expect.unreachable(),
      (error: unknown) => expectUniqueViolation(error),
    );
  });

  it('keeps project keys unique per workspace but not globally', async () => {
    const f = await createFixture();
    await prisma.project
      .create({
        data: { workspaceId: f.workspace.id, key: 'TST', name: 'Dup', createdById: f.user.id },
      })
      .then(
        () => expect.unreachable(),
        (error: unknown) => expectUniqueViolation(error),
      );

    const other = await prisma.workspace.create({
      data: { name: 'Other', slug: 'other', createdById: f.user.id },
    });
    await expect(
      prisma.project.create({
        data: { workspaceId: other.id, key: 'TST', name: 'Same key', createdById: f.user.id },
      }),
    ).resolves.toMatchObject({ key: 'TST' });
  });
});

describe('check constraints', () => {
  it('rejects emails that are not lower-cased', async () => {
    await expect(
      prisma.user.create({ data: { email: 'Mixed@Example.com', name: 'X', passwordHash: 'x' } }),
    ).rejects.toThrow(/User_email_lowercase/);
  });

  it.each(['web', '1AB', 'A', 'AB-C'])('rejects malformed project key %j', async (key) => {
    const f = await createFixture();
    await expect(
      prisma.project.create({
        data: { workspaceId: f.workspace.id, key, name: 'X', createdById: f.user.id },
      }),
    ).rejects.toThrow(/Project_key_format/);
  });

  it('rejects a target date before the start date', async () => {
    const f = await createFixture();
    await expect(
      prisma.project.update({
        where: { id: f.project.id },
        data: { startDate: new Date('2026-05-10'), targetDate: new Date('2026-05-01') },
      }),
    ).rejects.toThrow(/Project_dates_ordered/);
  });

  it('rejects negative estimates and invalid label colours', async () => {
    const f = await createFixture();
    await expect(
      prisma.task.create({ data: { ...taskData(f, 1, 'a0'), estimate: -1 } }),
    ).rejects.toThrow(/Task_estimate_nonnegative/);
    await expect(
      prisma.label.create({ data: { workspaceId: f.workspace.id, name: 'x', color: 'red' } }),
    ).rejects.toThrow(/Label_color_hex/);
  });
});

describe('test reset helper', () => {
  it('clears every table, so no test can see data left by another', async () => {
    const f = await createFixture();
    const other = await prisma.user.create({
      data: { email: 'other@example.com', name: 'Other', passwordHash: 'x' },
    });
    const task = await prisma.task.create({
      data: { ...taskData(f, 1, 'a0'), assigneeId: other.id },
    });
    const label = await prisma.label.create({
      data: { workspaceId: f.workspace.id, name: 'bug', color: '#ff0000' },
    });
    const future = new Date(Date.now() + 86_400_000);
    await prisma.$transaction([
      prisma.session.create({
        data: {
          userId: f.user.id,
          familyId: f.user.id,
          tokenHash: 'a'.repeat(64),
          expiresAt: future,
        },
      }),
      prisma.passwordResetToken.create({
        data: { userId: other.id, tokenHash: 'b'.repeat(64), expiresAt: future },
      }),
      prisma.invitation.create({
        data: {
          workspaceId: f.workspace.id,
          email: 'invitee@example.com',
          tokenHash: 'c'.repeat(64),
          invitedById: f.user.id,
          expiresAt: future,
        },
      }),
      prisma.projectMember.create({ data: { projectId: f.project.id, userId: other.id } }),
      prisma.taskLabel.create({ data: { taskId: task.id, labelId: label.id } }),
      prisma.comment.create({ data: { taskId: task.id, authorId: other.id, body: 'hi' } }),
      prisma.activity.create({
        data: {
          workspaceId: f.workspace.id,
          taskId: task.id,
          actorId: other.id,
          type: 'TASK_CREATED',
        },
      }),
      prisma.notification.create({
        data: {
          userId: other.id,
          workspaceId: f.workspace.id,
          type: 'TASK_ASSIGNED',
          taskId: task.id,
        },
      }),
      prisma.attachment.create({
        data: {
          workspaceId: f.workspace.id,
          taskId: task.id,
          uploadedById: other.id,
          fileName: 'a.png',
          mimeType: 'image/png',
          sizeBytes: 1,
          storageKey: 'k1',
        },
      }),
    ]);

    const before = await countRowsInAllTables(prisma);
    // Fails when a new table is added without a row here — extend the fixture.
    expect(Object.entries(before).filter(([, rows]) => rows === 0)).toEqual([]);

    await resetDatabase(prisma);

    const after = await countRowsInAllTables(prisma);
    expect(Object.entries(after).filter(([, rows]) => rows > 0)).toEqual([]);
  });
});

describe('referential behaviour', () => {
  it('deleting a workspace removes its projects, tasks and memberships', async () => {
    const f = await createFixture();
    await prisma.task.create({ data: taskData(f, 1, 'a0') });

    await prisma.workspace.delete({ where: { id: f.workspace.id } });

    await expect(prisma.project.count()).resolves.toBe(0);
    await expect(prisma.task.count()).resolves.toBe(0);
    await expect(prisma.workspaceMember.count()).resolves.toBe(0);
    await expect(prisma.user.count()).resolves.toBe(1);
  });

  it('keeps activity history when a task is deleted', async () => {
    const f = await createFixture();
    const task = await prisma.task.create({ data: taskData(f, 1, 'a0') });
    const comment = await prisma.comment.create({
      data: { taskId: task.id, authorId: f.user.id, body: 'hi' },
    });
    const activity = await prisma.activity.create({
      data: {
        workspaceId: f.workspace.id,
        projectId: f.project.id,
        taskId: task.id,
        actorId: f.user.id,
        type: 'TASK_CREATED',
      },
    });

    await prisma.task.delete({ where: { id: task.id } });

    await expect(prisma.comment.findUnique({ where: { id: comment.id } })).resolves.toBeNull();
    await expect(prisma.activity.findUnique({ where: { id: activity.id } })).resolves.toMatchObject(
      { taskId: null, type: 'TASK_CREATED' },
    );
  });

  it('unassigns tasks when the assignee is deleted', async () => {
    const f = await createFixture();
    const assignee = await prisma.user.create({
      data: { email: 'dev@example.com', name: 'Dev', passwordHash: 'x' },
    });
    const task = await prisma.task.create({
      data: { ...taskData(f, 1, 'a0'), assigneeId: assignee.id },
    });

    await prisma.user.delete({ where: { id: assignee.id } });

    await expect(prisma.task.findUnique({ where: { id: task.id } })).resolves.toMatchObject({
      assigneeId: null,
    });
  });
});
