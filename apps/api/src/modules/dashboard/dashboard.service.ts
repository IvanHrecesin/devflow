import {
  PRIORITIES,
  TASK_STATUSES,
  type DashboardProject,
  type DashboardResponse,
  type ThroughputPoint,
  type WorkloadEntry,
} from '@devflow/shared';
import { formatDateOnly, formatNullableDate, todayUtc } from '../../lib/dates.js';
import { notFound } from '../../lib/errors.js';
import { Prisma, type PrismaClient } from '../../lib/prisma.js';
import { toUserRef, userRefSelect } from '../../lib/selects.js';
import { taskInclude, toItem } from '../tasks/tasks.service.js';
import type { WorkspaceMembership } from '../workspaces/workspace-access.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DUE_SOON_DAYS = 7;
const MAX_PROJECTS = 50;
const MAX_WORKLOAD = 20;
const LIST_SIZE = 10;

const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);

/** Tasks per UTC day since `from`. Archived projects excluded unless filtered to one. */
function countPerDay(
  prisma: PrismaClient,
  column: 'createdAt' | 'completedAt',
  workspaceId: string,
  projectId: string | undefined,
  from: Date,
) {
  const field = Prisma.raw(`t."${column}"`); // column comes from the literal union above
  const scope = projectId
    ? Prisma.sql`AND t."projectId" = ${projectId}::uuid`
    : Prisma.sql`AND p."archivedAt" IS NULL`;
  return prisma.$queryRaw<{ day: string; n: number }[]>`
    SELECT to_char((${field} AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day, count(*)::int AS n
    FROM "Task" t
    JOIN "Project" p ON p."id" = t."projectId"
    WHERE t."workspaceId" = ${workspaceId}::uuid
      AND ${field} >= ${from}
      ${scope}
    GROUP BY 1`;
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
      const from = addDays(today, -(days - 1));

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
      const overdueWhere: Prisma.TaskWhereInput = { ...open, dueDate: { lt: today } };

      // Every figure comes from ONE batched transaction at REPEATABLE READ, so
      // the numbers agree with each other even while people are editing. A
      // batch runs its queries back to back on one connection: no parallel
      // queries inside a transaction and no interactive-transaction timer.
      const [
        byStatusRows,
        overdue,
        dueSoon,
        unassigned,
        assignedToMe,
        byPriorityRows,
        projectRows,
        projectStatusRows,
        projectOverdueRows,
        created,
        completed,
        workloadRows,
        workloadOverdueRows,
        overdueTasks,
        myTasks,
      ] = await prisma.$transaction(
        [
          prisma.task.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
          prisma.task.count({ where: overdueWhere }),
          prisma.task.count({
            where: { ...open, dueDate: { gte: today, lte: addDays(today, DUE_SOON_DAYS) } },
          }),
          prisma.task.count({ where: { ...open, assigneeId: null } }),
          prisma.task.count({ where: { ...open, assigneeId: userId } }),
          prisma.task.groupBy({ by: ['priority'], where: open, _count: { _all: true } }),
          prisma.project.findMany({
            where: projectId ? { id: projectId } : { workspaceId, archivedAt: null },
            select: { id: true, key: true, name: true, status: true, targetDate: true },
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
            take: MAX_PROJECTS,
          }),
          prisma.task.groupBy({
            by: ['projectId', 'status'],
            where: base,
            _count: { _all: true },
          }),
          prisma.task.groupBy({ by: ['projectId'], where: overdueWhere, _count: { _all: true } }),
          countPerDay(prisma, 'createdAt', workspaceId, projectId, from),
          countPerDay(prisma, 'completedAt', workspaceId, projectId, from),
          prisma.task.groupBy({
            by: ['assigneeId'],
            where: { ...open, assigneeId: { not: null } },
            _count: { _all: true },
            orderBy: { _count: { assigneeId: 'desc' } },
            take: MAX_WORKLOAD,
          }),
          prisma.task.groupBy({
            by: ['assigneeId'],
            where: { ...overdueWhere, assigneeId: { not: null } },
            _count: { _all: true },
          }),
          prisma.task.findMany({
            where: overdueWhere,
            include: taskInclude,
            orderBy: [{ dueDate: 'asc' }, { priority: 'desc' }, { id: 'asc' }],
            take: LIST_SIZE,
          }),
          prisma.task.findMany({
            where: { ...open, assigneeId: userId },
            include: taskInclude,
            orderBy: [
              { dueDate: { sort: 'asc', nulls: 'last' } },
              { priority: 'desc' },
              { id: 'asc' },
            ],
            take: LIST_SIZE,
          }),
        ],
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );

      // ── Shape the rows ──
      const statusCount = new Map(byStatusRows.map((r) => [r.status, r._count._all]));
      const byStatus = TASK_STATUSES.map((status) => ({
        status,
        count: statusCount.get(status) ?? 0,
      }));
      const total = byStatus.reduce((sum, s) => sum + s.count, 0);
      const done = statusCount.get('DONE') ?? 0;

      const priorityCount = new Map(byPriorityRows.map((r) => [r.priority, r._count._all]));
      const byPriority = [...PRIORITIES].reverse().map((priority) => ({
        priority,
        count: priorityCount.get(priority) ?? 0,
      }));

      const perProject = new Map<string, { total: number; done: number; overdue: number }>();
      const countsFor = (id: string) => {
        let c = perProject.get(id);
        if (!c) {
          c = { total: 0, done: 0, overdue: 0 };
          perProject.set(id, c);
        }
        return c;
      };
      for (const row of projectStatusRows) {
        const c = countsFor(row.projectId);
        c.total += row._count._all;
        if (row.status === 'DONE') c.done += row._count._all;
      }
      for (const row of projectOverdueRows) countsFor(row.projectId).overdue = row._count._all;
      const projects: DashboardProject[] = projectRows.map((p) => {
        const c = perProject.get(p.id) ?? { total: 0, done: 0, overdue: 0 };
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

      const createdByDay = new Map(created.map((r) => [r.day, r.n]));
      const completedByDay = new Map(completed.map((r) => [r.day, r.n]));
      const throughput: ThroughputPoint[] = Array.from({ length: days }, (_, i) => {
        const date = formatDateOnly(addDays(from, i));
        return {
          date,
          created: createdByDay.get(date) ?? 0,
          completed: completedByDay.get(date) ?? 0,
        };
      });

      // Display names only (not part of the counted snapshot).
      const assigneeIds = workloadRows.flatMap((r) => (r.assigneeId ? [r.assigneeId] : []));
      const users = await prisma.user.findMany({
        where: { id: { in: assigneeIds } },
        select: userRefSelect,
      });
      const userById = new Map(users.map((u) => [u.id, u]));
      const overdueById = new Map(workloadOverdueRows.map((r) => [r.assigneeId, r._count._all]));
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
  };
}
