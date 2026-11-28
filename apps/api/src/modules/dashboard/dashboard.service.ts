import {
  PRIORITIES,
  TASK_STATUSES,
  type DashboardResponse,
  type ThroughputPoint,
  type WorkloadEntry,
} from '@devflow/shared';
import { formatDateOnly, formatNullableDate, todayUtc } from '../../lib/dates.js';
import { notFound } from '../../lib/errors.js';
import { Prisma, type PrismaClient } from '../../lib/prisma.js';
import { toUserRef, userRefSelect, type Tx } from '../../lib/selects.js';
import { taskCounts } from '../projects/projects.service.js';
import { taskInclude, toItem } from '../tasks/tasks.service.js';
import type { WorkspaceMembership } from '../workspaces/workspace-access.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DUE_SOON_DAYS = 7;
const MAX_PROJECTS = 50;
const MAX_WORKLOAD = 20;
const LIST_SIZE = 10;

const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);

/** Tasks per UTC day since `from`, keyed YYYY-MM-DD. Archived projects excluded unless filtered to one. */
async function countPerDay(
  tx: Tx,
  column: 'createdAt' | 'completedAt',
  workspaceId: string,
  projectId: string | undefined,
  from: Date,
): Promise<Map<string, number>> {
  const field = Prisma.raw(`t."${column}"`); // column comes from the literal union above
  const scope = projectId
    ? Prisma.sql`AND t."projectId" = ${projectId}::uuid`
    : Prisma.sql`AND p."archivedAt" IS NULL`;
  const rows = await tx.$queryRaw<{ day: string; n: number }[]>`
    SELECT to_char((${field} AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day, count(*)::int AS n
    FROM "Task" t
    JOIN "Project" p ON p."id" = t."projectId"
    WHERE t."workspaceId" = ${workspaceId}::uuid
      AND ${field} >= ${from}
      ${scope}
    GROUP BY 1`;
  return new Map(rows.map((r) => [r.day, r.n]));
}

export type DashboardService = ReturnType<typeof createDashboardService>;

export function createDashboardService({ prisma }: { prisma: PrismaClient }) {
  return {
    async get(
      membership: WorkspaceMembership,
      query: { projectId?: string | undefined; days: number },
    ): Promise<DashboardResponse> {
      const { workspaceId, userId } = membership;
      const { projectId, days } = query;
      const now = new Date();
      const today = todayUtc(now);

      if (projectId) {
        const project = await prisma.project.findFirst({
          where: { id: projectId, workspaceId },
          select: { id: true },
        });
        if (!project) throw notFound('Project');
      }

      // A single project is shown even when archived; otherwise archived
      // projects' tasks are left out of every figure.
      const base: Prisma.TaskWhereInput = projectId
        ? { workspaceId, projectId }
        : { workspaceId, project: { archivedAt: null } };
      const open: Prisma.TaskWhereInput = { ...base, status: { not: 'DONE' } };

      // Repeatable read: every query sees the same snapshot, so the figures
      // agree with each other even while people are editing.
      return prisma.$transaction(
        async (tx) => {
          const byStatusRows = await tx.task.groupBy({
            by: ['status'],
            where: base,
            _count: { _all: true },
          });
          const statusCount = new Map(byStatusRows.map((r) => [r.status, r._count._all]));
          const byStatus = TASK_STATUSES.map((status) => ({
            status,
            count: statusCount.get(status) ?? 0,
          }));
          const total = byStatus.reduce((sum, s) => sum + s.count, 0);
          const done = statusCount.get('DONE') ?? 0;

          const overdue = await tx.task.count({ where: { ...open, dueDate: { lt: today } } });
          const dueSoon = await tx.task.count({
            where: { ...open, dueDate: { gte: today, lte: addDays(today, DUE_SOON_DAYS) } },
          });
          const unassigned = await tx.task.count({ where: { ...open, assigneeId: null } });
          const assignedToMe = await tx.task.count({ where: { ...open, assigneeId: userId } });

          const byPriorityRows = await tx.task.groupBy({
            by: ['priority'],
            where: open,
            _count: { _all: true },
          });
          const priorityCount = new Map(byPriorityRows.map((r) => [r.priority, r._count._all]));
          const byPriority = [...PRIORITIES].reverse().map((priority) => ({
            priority,
            count: priorityCount.get(priority) ?? 0,
          }));

          const projectRows = await tx.project.findMany({
            where: projectId ? { id: projectId } : { workspaceId, archivedAt: null },
            select: { id: true, key: true, name: true, status: true, targetDate: true },
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
            take: MAX_PROJECTS,
          });
          const counts = await taskCounts(
            tx,
            projectRows.map((p) => p.id),
          );
          const projects = projectRows.map((p) => {
            const c = counts.get(p.id) ?? { total: 0, done: 0, overdue: 0 };
            return {
              id: p.id,
              key: p.key,
              name: p.name,
              status: p.status,
              targetDate: formatNullableDate(p.targetDate),
              ...c,
              progress: c.total === 0 ? 0 : Math.round((c.done / c.total) * 1000) / 1000,
            };
          });

          const from = addDays(today, -(days - 1));
          const created = await countPerDay(tx, 'createdAt', workspaceId, projectId, from);
          const completed = await countPerDay(tx, 'completedAt', workspaceId, projectId, from);
          const throughput: ThroughputPoint[] = Array.from({ length: days }, (_, i) => {
            const date = formatDateOnly(addDays(from, i));
            return { date, created: created.get(date) ?? 0, completed: completed.get(date) ?? 0 };
          });

          const workloadRows = await tx.task.groupBy({
            by: ['assigneeId'],
            where: { ...open, assigneeId: { not: null } },
            _count: { _all: true },
            orderBy: { _count: { assigneeId: 'desc' } },
            take: MAX_WORKLOAD,
          });
          const assigneeIds = workloadRows.flatMap((r) => (r.assigneeId ? [r.assigneeId] : []));
          const overdueByAssignee = await tx.task.groupBy({
            by: ['assigneeId'],
            where: { ...open, assigneeId: { in: assigneeIds }, dueDate: { lt: today } },
            _count: { _all: true },
          });
          const users = await tx.user.findMany({
            where: { id: { in: assigneeIds } },
            select: userRefSelect,
          });
          const userById = new Map(users.map((u) => [u.id, u]));
          const overdueById = new Map(overdueByAssignee.map((r) => [r.assigneeId, r._count._all]));
          const workload: WorkloadEntry[] = workloadRows
            .flatMap((r) => {
              const user = r.assigneeId ? userById.get(r.assigneeId) : undefined;
              return user
                ? [
                    {
                      user: toUserRef(user),
                      open: r._count._all,
                      overdue: overdueById.get(user.id) ?? 0,
                    },
                  ]
                : [];
            })
            .sort((a, b) => b.open - a.open || a.user.name.localeCompare(b.user.name));

          const overdueTasks = await tx.task.findMany({
            where: { ...open, dueDate: { lt: today } },
            include: taskInclude,
            orderBy: [{ dueDate: 'asc' }, { priority: 'desc' }, { id: 'asc' }],
            take: LIST_SIZE,
          });
          const myTasks = await tx.task.findMany({
            where: { ...open, assigneeId: userId },
            include: taskInclude,
            orderBy: [
              { dueDate: { sort: 'asc', nulls: 'last' } },
              { priority: 'desc' },
              { id: 'asc' },
            ],
            take: LIST_SIZE,
          });

          return {
            generatedAt: now.toISOString(),
            today: formatDateOnly(today),
            projectId: projectId ?? null,
            totals: {
              total,
              open: total - done,
              done,
              overdue,
              dueSoon,
              unassigned,
              assignedToMe,
            },
            byStatus,
            byPriority,
            projects,
            throughput,
            workload,
            overdueTasks: overdueTasks.map(toItem),
            myTasks: myTasks.map(toItem),
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 15_000 },
      );
    },
  };
}
