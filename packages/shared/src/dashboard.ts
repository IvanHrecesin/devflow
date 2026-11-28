import { z } from 'zod';
import type { UserRef } from './common.js';
import type { Priority, ProjectStatus, TaskStatus } from './enums.js';
import type { TaskItem } from './tasks.js';

export const DASHBOARD_MAX_DAYS = 90;

export const dashboardQuerySchema = z.object({
  /** Narrow every figure to one project. */
  projectId: z.uuid().optional(),
  /** Length of the throughput series, ending today (UTC). */
  days: z.coerce.number().int().min(7).max(DASHBOARD_MAX_DAYS).default(30),
});
export type DashboardQuery = z.input<typeof dashboardQuerySchema>;

export interface DashboardTotals {
  total: number;
  open: number;
  done: number;
  /** Open and due before today. */
  overdue: number;
  /** Open and due today or within the next 7 days. */
  dueSoon: number;
  unassigned: number;
  /** Open tasks assigned to the caller. */
  assignedToMe: number;
}

export interface DashboardProject {
  id: string;
  key: string;
  name: string;
  status: ProjectStatus;
  targetDate: string | null;
  total: number;
  done: number;
  overdue: number;
  /** done / total, 0 when the project has no tasks. */
  progress: number;
}

export interface ThroughputPoint {
  /** UTC calendar day, YYYY-MM-DD. */
  date: string;
  created: number;
  completed: number;
}

export interface WorkloadEntry {
  user: UserRef;
  open: number;
  overdue: number;
}

/**
 * Everything the dashboard shows, computed from one consistent snapshot of
 * the workspace. Tasks of archived projects are excluded throughout.
 */
export interface DashboardResponse {
  generatedAt: string;
  /** The UTC date the figures are relative to. */
  today: string;
  projectId: string | null;
  totals: DashboardTotals;
  /** Every status, in board order, including zero counts. */
  byStatus: { status: TaskStatus; count: number }[];
  /** Open tasks per priority, most urgent first, including zero counts. */
  byPriority: { priority: Priority; count: number }[];
  /** Active projects by name (at most 50). */
  projects: DashboardProject[];
  /** One point per day for the last `days` days, oldest first. */
  throughput: ThroughputPoint[];
  /** Open work per assignee, busiest first (at most 20). */
  workload: WorkloadEntry[];
  /** The 10 most overdue open tasks. */
  overdueTasks: TaskItem[];
  /** The caller's next 10 open tasks, soonest due first. */
  myTasks: TaskItem[];
}
