import { pathToFileURL } from 'node:url';
import { generateNKeysBetween } from 'fractional-indexing';
import { getEnv } from '../src/config/env.js';
import type { TaskStatus } from '../src/generated/prisma/enums.js';
import { createPrismaClient, type Prisma, type PrismaClient } from '../src/lib/prisma.js';
import { hashPassword } from '../src/lib/password.js';
import {
  ACME,
  ACME_PROJECTS,
  DEMO_PASSWORD,
  DEMO_USERS,
  type DemoProject,
  type DemoUserKey,
  LABELS,
  NORTHWIND,
  NORTHWIND_PROJECTS,
} from './seed-data.js';

type Tx = Prisma.TransactionClient;
type UserIds = Record<DemoUserKey, string>;

interface WorkspaceDef {
  slug: string;
  name: string;
  owner: DemoUserKey;
  members: { user: DemoUserKey; role: 'OWNER' | 'ADMIN' | 'MEMBER' }[];
}

export interface SeedSummary {
  users: number;
  workspaces: number;
  projects: number;
  tasks: number;
  comments: number;
}

const DAY_MS = 86_400_000;

/** Calendar date `days` from `now`, at UTC midnight (for DATE columns). */
function dateFromToday(now: Date, days: number): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days));
}

function timestampFromNow(now: Date, days: number, hours = 0): Date {
  return new Date(now.getTime() + days * DAY_MS + hours * 3_600_000);
}

/**
 * Replaces the demo workspaces and demo users with a fresh copy.
 * Idempotent: running it twice yields the same data set. Other data is untouched.
 */
export async function seedDemoData(prisma: PrismaClient, now = new Date()): Promise<SeedSummary> {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const summary: SeedSummary = { users: 0, workspaces: 0, projects: 0, tasks: 0, comments: 0 };

  await prisma.$transaction(
    async (tx) => {
      // Workspaces first: they cascade to everything that references demo users.
      await tx.workspace.deleteMany({ where: { slug: { in: [ACME.slug, NORTHWIND.slug] } } });
      await tx.user.deleteMany({ where: { email: { in: DEMO_USERS.map((u) => u.email) } } });

      const userIds = {} as UserIds;
      for (const user of DEMO_USERS) {
        const created = await tx.user.create({
          data: {
            email: user.email,
            name: user.name,
            passwordHash,
            createdAt: timestampFromNow(now, -150),
          },
        });
        userIds[user.key] = created.id;
        summary.users++;
      }

      for (const [workspace, projects] of [
        [ACME, ACME_PROJECTS],
        [NORTHWIND, NORTHWIND_PROJECTS],
      ] as const) {
        await seedWorkspace(tx, workspace, projects, userIds, now, summary);
        summary.workspaces++;
      }
    },
    { timeout: 60_000 },
  );

  return summary;
}

async function seedWorkspace(
  tx: Tx,
  def: WorkspaceDef,
  projects: readonly DemoProject[],
  users: UserIds,
  now: Date,
  summary: SeedSummary,
): Promise<void> {
  const ownerId = users[def.owner];
  const workspace = await tx.workspace.create({
    data: {
      name: def.name,
      slug: def.slug,
      createdById: ownerId,
      createdAt: timestampFromNow(now, -140),
      members: {
        create: def.members.map((m) => ({ userId: users[m.user], role: m.role })),
      },
    },
  });

  await tx.activity.createMany({
    data: def.members
      .filter((m) => m.user !== def.owner)
      .map((m, i) => ({
        workspaceId: workspace.id,
        actorId: users[m.user],
        type: 'MEMBER_JOINED' as const,
        data: { role: m.role },
        createdAt: timestampFromNow(now, -139 + i),
      })),
  });

  await tx.label.createMany({
    data: LABELS.map((l) => ({ workspaceId: workspace.id, name: l.name, color: l.color })),
  });
  const labelIds = new Map(
    (await tx.label.findMany({ where: { workspaceId: workspace.id } })).map((l) => [l.name, l.id]),
  );

  for (const project of projects) {
    await seedProject(tx, workspace.id, project, users, labelIds, now, summary);
    summary.projects++;
  }
}

async function seedProject(
  tx: Tx,
  workspaceId: string,
  def: DemoProject,
  users: UserIds,
  labelIds: Map<string, string>,
  now: Date,
  summary: SeedSummary,
): Promise<void> {
  const leadId = users[def.lead];
  // Planned projects may start in the future, but were created in the past.
  const projectCreatedAt = timestampFromNow(now, Math.min(def.start ?? 0, -7) - 5);
  /** `hours` after `from`, but never later than a few minutes ago. */
  const after = (from: Date, hours: number, minutesAgo = 5) =>
    new Date(Math.min(from.getTime() + hours * 3_600_000, now.getTime() - minutesAgo * 60_000));

  const project = await tx.project.create({
    data: {
      workspaceId,
      key: def.key,
      name: def.name,
      description: def.description,
      status: def.status,
      startDate: def.start === undefined ? null : dateFromToday(now, def.start),
      targetDate: def.target === undefined ? null : dateFromToday(now, def.target),
      archivedAt: def.archived ? after(timestampFromNow(now, (def.target ?? 0) + 2), 0, 60) : null,
      taskCounter: def.tasks.length,
      createdById: leadId,
      createdAt: projectCreatedAt,
      members: { create: def.members.map((key) => ({ userId: users[key] })) },
    },
  });

  await tx.activity.create({
    data: {
      workspaceId,
      projectId: project.id,
      actorId: leadId,
      type: 'PROJECT_CREATED',
      data: { name: def.name },
      createdAt: projectCreatedAt,
    },
  });
  if (def.archived) {
    await tx.activity.create({
      data: {
        workspaceId,
        projectId: project.id,
        actorId: leadId,
        type: 'PROJECT_ARCHIVED',
        data: { name: def.name },
        createdAt: project.archivedAt ?? now,
      },
    });
  }

  // Positions are generated per column so each column starts with evenly spaced keys.
  const positionsByStatus = new Map<TaskStatus, string[]>();
  for (const status of new Set(def.tasks.map((t) => t.status))) {
    const count = def.tasks.filter((t) => t.status === status).length;
    positionsByStatus.set(status, generateNKeysBetween(null, null, count));
  }
  const nextPosition = (status: TaskStatus): string => {
    const key = positionsByStatus.get(status)?.shift();
    if (!key) throw new Error(`No position left for ${status}`);
    return key;
  };

  for (const [index, t] of def.tasks.entries()) {
    const reporterId = users[t.reporter];
    const assigneeId = t.assignee ? users[t.assignee] : null;
    // Spread creation dates evenly from the project's start to yesterday,
    // oldest first, so the dashboard's recent-activity charts have data.
    // Planned projects may start in the future; their tasks were written during planning.
    const start = Math.min(def.start ?? -10, -7);
    const span = def.tasks.length > 1 ? (-1 - start) / (def.tasks.length - 1) : 0;
    const createdOffset = Math.round(start + index * span);
    const createdAt = timestampFromNow(now, createdOffset, 9);
    const isDone = t.status === 'DONE';
    // Completed around the due date, but after creation and never in the future.
    const completedAt = new Date(
      Math.min(
        Math.max(
          timestampFromNow(now, Math.min(t.due ?? -1, -1), 16).getTime(),
          createdAt.getTime() + 2 * 3_600_000,
        ),
        now.getTime() - 3_600_000,
      ),
    );

    const task = await tx.task.create({
      data: {
        workspaceId,
        projectId: project.id,
        number: index + 1,
        title: t.title,
        description: t.description ?? null,
        status: t.status,
        priority: t.priority,
        position: nextPosition(t.status),
        assigneeId,
        reporterId,
        dueDate: t.due === undefined ? null : dateFromToday(now, t.due),
        estimate: t.estimate ?? null,
        completedAt: isDone ? completedAt : null,
        createdAt,
        labels: {
          create: (t.labels ?? []).map((name) => {
            const labelId = labelIds.get(name);
            if (!labelId) throw new Error(`Unknown label ${name}`);
            return { labelId };
          }),
        },
      },
    });
    summary.tasks++;
    const key = `${def.key}-${index + 1}`;

    const activities: Prisma.ActivityCreateManyInput[] = [
      {
        workspaceId,
        projectId: project.id,
        taskId: task.id,
        actorId: reporterId,
        type: 'TASK_CREATED',
        data: { key, title: t.title },
        createdAt,
      },
    ];
    if (t.status !== 'BACKLOG' && t.status !== 'TODO') {
      activities.push({
        workspaceId,
        projectId: project.id,
        taskId: task.id,
        actorId: assigneeId ?? reporterId,
        type: 'TASK_MOVED',
        data: { key, from: 'TODO', to: t.status },
        createdAt: after(createdAt, 20, 30),
      });
    }

    const notifications: Prisma.NotificationCreateManyInput[] = [];
    if (assigneeId && assigneeId !== reporterId) {
      notifications.push({
        userId: assigneeId,
        workspaceId,
        type: 'TASK_ASSIGNED',
        actorId: reporterId,
        taskId: task.id,
        data: { key, title: t.title },
        readAt: isDone ? after(createdAt, 20, 20) : null,
        createdAt,
      });
    }

    for (const [commentIndex, c] of (t.comments ?? []).entries()) {
      const authorId = users[c.author];
      // Later comments stay later, even when capped near "now".
      const commentAt = after(createdAt, 26 + commentIndex * 3, 15 - commentIndex);
      await tx.comment.create({
        data: { taskId: task.id, authorId, body: c.body, createdAt: commentAt },
      });
      summary.comments++;
      activities.push({
        workspaceId,
        projectId: project.id,
        taskId: task.id,
        actorId: authorId,
        type: 'COMMENT_ADDED',
        data: { key, excerpt: c.body.slice(0, 80) },
        createdAt: commentAt,
      });
      if (assigneeId && assigneeId !== authorId) {
        notifications.push({
          userId: assigneeId,
          workspaceId,
          type: 'TASK_COMMENTED',
          actorId: authorId,
          taskId: task.id,
          data: { key, title: t.title, excerpt: c.body.slice(0, 80) },
          readAt: null,
          createdAt: commentAt,
        });
      }
    }

    await tx.activity.createMany({ data: activities });
    if (notifications.length) await tx.notification.createMany({ data: notifications });
  }
}

async function main(): Promise<void> {
  const env = getEnv();
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed demo data when NODE_ENV=production.');
  }
  const prisma = createPrismaClient(env.DATABASE_URL);
  try {
    // Docker Compose seeds on every start; this keeps people's own changes.
    if (process.env.SEED_ONLY_IF_EMPTY === 'true' && (await prisma.user.count()) > 0) {
      console.info('Database already has users; skipping the demo seed.');
      return;
    }
    const summary = await seedDemoData(prisma);
    console.info('Seeded demo data:', summary);
    console.info(`Sign in as ava@devflow.dev with password "${DEMO_PASSWORD}".`);
  } finally {
    await prisma.$disconnect();
  }
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
