import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_PASSWORD } from '../../prisma/seed-data.js';
import { seedDemoData } from '../../prisma/seed.js';
import { verifyPassword } from '../../src/lib/password.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';

const prisma = getTestPrisma();
const now = new Date('2026-06-15T12:00:00Z');

beforeAll(async () => {
  await resetDatabase(prisma);
  await seedDemoData(prisma, now);
});

afterAll(async () => {
  await disconnectTestPrisma();
});

describe('demo seed', () => {
  it('creates sign-in-able demo users', async () => {
    const ava = await prisma.user.findUniqueOrThrow({ where: { email: 'ava@devflow.dev' } });
    await expect(verifyPassword(ava.passwordHash, DEMO_PASSWORD)).resolves.toBe(true);
  });

  it('gives the demo workspace an owner, an admin and members', async () => {
    const members = await prisma.workspaceMember.findMany({
      where: { workspace: { slug: 'acme' } },
      select: { role: true },
    });
    const roles = members.map((m) => m.role);
    expect(roles.filter((r) => r === 'OWNER')).toHaveLength(1);
    expect(roles).toContain('ADMIN');
    expect(roles).toContain('MEMBER');
  });

  it('keeps the second workspace isolated from the demo owner', async () => {
    const membership = await prisma.workspaceMember.findFirst({
      where: { workspace: { slug: 'northwind' }, user: { email: 'ava@devflow.dev' } },
    });
    expect(membership).toBeNull();
  });

  it('produces explorable boards with consistent task numbering', async () => {
    const projects = await prisma.project.findMany({
      where: { workspace: { slug: 'acme' } },
      include: { tasks: { select: { number: true, status: true } } },
    });
    expect(projects.length).toBeGreaterThanOrEqual(3);
    expect(projects.some((p) => p.archivedAt !== null)).toBe(true);

    for (const project of projects) {
      const numbers = project.tasks.map((t) => t.number).sort((a, b) => a - b);
      expect(numbers).toEqual(numbers.map((_, i) => i + 1));
      expect(project.taskCounter).toBe(project.tasks.length);
    }
    const statuses = new Set(projects.flatMap((p) => p.tasks.map((t) => t.status)));
    expect(statuses).toEqual(new Set(['BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']));
  });

  it('includes overdue work, completed work and unread notifications for the dashboard', async () => {
    const today = new Date(Date.UTC(2026, 5, 15));
    const overdue = await prisma.task.count({
      where: { workspace: { slug: 'acme' }, dueDate: { lt: today }, status: { not: 'DONE' } },
    });
    const done = await prisma.task.findMany({
      where: { workspace: { slug: 'acme' }, status: 'DONE' },
      select: { completedAt: true },
    });
    const unread = await prisma.notification.count({ where: { readAt: null } });

    expect(overdue).toBeGreaterThan(0);
    expect(done.length).toBeGreaterThan(0);
    expect(done.every((t) => t.completedAt !== null)).toBe(true);
    expect(unread).toBeGreaterThan(0);
  });

  it('has consistent timestamps and recent activity for the dashboard charts', async () => {
    const tasks = await prisma.task.findMany({
      where: { workspace: { slug: 'acme' } },
      select: { createdAt: true, completedAt: true },
    });
    for (const t of tasks) {
      expect(t.createdAt.getTime()).toBeLessThanOrEqual(now.getTime());
      if (t.completedAt) {
        expect(t.completedAt.getTime()).toBeGreaterThan(t.createdAt.getTime());
        expect(t.completedAt.getTime()).toBeLessThanOrEqual(now.getTime());
      }
    }
    const twoWeeksAgo = now.getTime() - 14 * 24 * 3_600_000;
    expect(tasks.filter((t) => t.createdAt.getTime() >= twoWeeksAgo).length).toBeGreaterThan(3);
    expect(
      tasks.filter((t) => t.completedAt && t.completedAt.getTime() >= twoWeeksAgo).length,
    ).toBeGreaterThan(0);
  });

  it('never dates anything in the future, and names the task in feed entries', async () => {
    const limit = now.getTime();
    const [activities, comments, notifications, projects] = await Promise.all([
      prisma.activity.findMany({
        select: { createdAt: true, type: true, taskId: true, data: true },
      }),
      prisma.comment.findMany({ select: { createdAt: true } }),
      prisma.notification.findMany({ select: { createdAt: true, readAt: true } }),
      prisma.project.findMany({ select: { createdAt: true, archivedAt: true } }),
    ]);
    const stamps = [
      ...activities.map((a) => a.createdAt),
      ...comments.map((c) => c.createdAt),
      ...notifications.flatMap((n) => [n.createdAt, n.readAt]),
      ...projects.flatMap((p) => [p.createdAt, p.archivedAt]),
    ].filter((d): d is Date => d !== null);
    expect(stamps.every((d) => d.getTime() <= limit)).toBe(true);

    const taskEntries = activities.filter((a) => a.taskId !== null);
    expect(taskEntries.length).toBeGreaterThan(0);
    expect(taskEntries.every((a) => typeof (a.data as { key?: unknown }).key === 'string')).toBe(
      true,
    );
  });

  it('is idempotent', async () => {
    const before = await prisma.task.count();
    await seedDemoData(prisma, now);
    await expect(prisma.task.count()).resolves.toBe(before);
    await expect(prisma.workspace.count()).resolves.toBe(2);
    await expect(prisma.user.count()).resolves.toBe(5);
  });
});
