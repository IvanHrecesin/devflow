import type { ActivityItem, Paginated, TaskItem } from '@devflow/shared';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  CircleDot,
  Inbox,
  UserRound,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { BarRows } from '../../components/charts/BarRows';
import { LineChart } from '../../components/charts/LineChart';
import { StatTile } from '../../components/charts/StatTile';
import { ErrorState } from '../../components/ErrorState';
import { Avatar } from '../../components/ui/Avatar';
import { SelectField } from '../../components/ui/Field';
import { LoadingBlock } from '../../components/ui/Spinner';
import { PageHeader } from '../../layouts/AppShell';
import { api } from '../../lib/api/client';
import { cn } from '../../lib/cn';
import { queryKeys } from '../../lib/query-keys';
import { cardClass } from '../../lib/styles';
import { fullDateTime, timeAgo } from '../../lib/time';
import { useProjects } from '../projects/projects-api';
import { describeActivity } from '../tasks/describe-activity';
import { PriorityIcon } from '../tasks/PriorityIcon';
import { formatDue, PRIORITY_LABELS, STATUS_LABELS } from '../tasks/task-meta';
import { useCurrentWorkspace } from '../workspaces/current-workspace';
import { useDashboard } from './dashboard-api';

const shortDay = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const formatDay = (iso: string) => shortDay.format(new Date(`${iso}T00:00:00Z`));

function Card({
  title,
  children,
  action,
  className,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn(cardClass, 'p-4', className)} aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function TaskList({ tasks, slug, empty }: { tasks: TaskItem[]; slug: string; empty: string }) {
  if (tasks.length === 0) return <p className="py-2 text-sm text-neutral-500">{empty}</p>;
  return (
    <ul className="-mx-2 divide-y divide-neutral-100 dark:divide-neutral-800">
      {tasks.map((t) => (
        <li key={t.id}>
          <Link
            to={`/w/${slug}/tasks/${t.id}`}
            className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
          >
            <PriorityIcon priority={t.priority} className="size-3.5 shrink-0" />
            <span className="w-14 shrink-0 text-xs text-neutral-500 tabular-nums">{t.key}</span>
            <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
            {t.dueDate && (
              <span className="shrink-0 text-xs text-neutral-500">{formatDue(t.dueDate)}</span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function RecentActivity({ workspaceId, projectId }: { workspaceId: string; projectId: string }) {
  const activity = useQuery({
    queryKey: [...queryKeys.dashboards(workspaceId), 'activity', projectId],
    queryFn: ({ signal }) =>
      api<Paginated<ActivityItem>>(`/api/workspaces/${workspaceId}/activity`, {
        query: { projectId: projectId || undefined, limit: 12 },
        signal,
      }),
    select: (data) => data.items,
  });
  if (activity.isPending) return <LoadingBlock label="Loading activity" />;
  if (activity.isError) return <p className="text-sm text-red-600">Could not load activity.</p>;
  if (activity.data.length === 0)
    return <p className="text-sm text-neutral-500">No activity yet.</p>;
  return (
    <ul className="space-y-3">
      {activity.data.map((item) => (
        <li key={item.id} className="flex gap-2.5">
          <Avatar name={item.actor.name} id={item.actor.id} size="sm" className="mt-0.5" />
          <p className="min-w-0 text-sm">
            <span className="font-medium">{item.actor.name}</span>{' '}
            <span className="text-neutral-600 dark:text-neutral-400">
              {describeActivity(item, true)}
            </span>
            <time
              dateTime={item.createdAt}
              title={fullDateTime(item.createdAt)}
              className="ml-1.5 text-xs text-neutral-500"
            >
              {timeAgo(item.createdAt)}
            </time>
          </p>
        </li>
      ))}
    </ul>
  );
}

export function DashboardPage() {
  const workspace = useCurrentWorkspace();
  const [projectId, setProjectId] = useState('');
  const [days, setDays] = useState(30);
  const dashboard = useDashboard(workspace.id, projectId, days);
  const projects = useProjects(workspace.id, 'false');
  const projectOptions = projects.data?.pages.flatMap((p) => p.items) ?? [];
  const d = dashboard.data;
  const searchBase = `/w/${workspace.slug}/search`;

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={
          d ? `Figures for ${workspace.name} as of ${formatDay(d.today)} (UTC).` : undefined
        }
        actions={
          <div className="flex gap-2">
            <SelectField
              label="Project"
              hideLabel
              className="h-8 w-44 py-0"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">All projects</option>
              {projectOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Time range"
              hideLabel
              className="h-8 w-36 py-0"
              value={String(days)}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              <option value="7">Last 7 days</option>
              <option value="14">Last 14 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </SelectField>
          </div>
        }
      />
      <div className="space-y-4 px-4 py-6 sm:px-8" aria-busy={dashboard.isFetching}>
        {dashboard.isPending ? (
          <LoadingBlock label="Loading dashboard" />
        ) : dashboard.isError || !d ? (
          <ErrorState error={dashboard.error} onRetry={() => void dashboard.refetch()} />
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <StatTile
                label="Open tasks"
                value={d.totals.open}
                icon={<CircleDot className="size-3.5" aria-hidden />}
                hint={`of ${d.totals.total} in total`}
              />
              <StatTile
                label="Overdue"
                value={d.totals.overdue}
                tone="critical"
                icon={<AlertCircle className="size-3.5" aria-hidden />}
                hint={
                  <Link className="hover:underline" to={`${searchBase}?overdue=true&sort=due`}>
                    View overdue
                  </Link>
                }
              />
              <StatTile
                label="Due in 7 days"
                value={d.totals.dueSoon}
                icon={<CalendarClock className="size-3.5" aria-hidden />}
              />
              <StatTile
                label="Done"
                value={d.totals.done}
                icon={<CheckCircle2 className="size-3.5" aria-hidden />}
                hint={
                  d.totals.total
                    ? `${Math.round((d.totals.done / d.totals.total) * 100)}% of all tasks`
                    : undefined
                }
              />
              <StatTile
                label="Assigned to me"
                value={d.totals.assignedToMe}
                icon={<UserRound className="size-3.5" aria-hidden />}
                hint={
                  <Link
                    className="hover:underline"
                    to={`${searchBase}?assignee=me&status=BACKLOG,TODO,IN_PROGRESS,IN_REVIEW&sort=due`}
                  >
                    View my tasks
                  </Link>
                }
              />
              <StatTile
                label="Unassigned"
                value={d.totals.unassigned}
                icon={<Inbox className="size-3.5" aria-hidden />}
              />
            </dl>

            <div className="grid gap-4 xl:grid-cols-3">
              <Card title="Created vs completed" className="xl:col-span-2">
                <LineChart
                  title={`Tasks per day, last ${days} days`}
                  formatX={formatDay}
                  series={[
                    { key: 'created', label: 'Created', color: 'var(--series-1)' },
                    { key: 'completed', label: 'Completed', color: 'var(--series-2)' },
                  ]}
                  points={d.throughput.map((p) => ({
                    x: p.date,
                    values: { created: p.created, completed: p.completed },
                  }))}
                />
              </Card>
              <Card title="Tasks by status">
                <BarRows
                  unit="tasks"
                  rows={d.byStatus.map((s) => ({
                    key: s.status,
                    label: STATUS_LABELS[s.status],
                    text: STATUS_LABELS[s.status],
                    value: s.count,
                  }))}
                />
              </Card>
            </div>

            <div className="grid gap-4 xl:grid-cols-3">
              <Card title="Project progress" className="xl:col-span-2">
                {d.projects.length === 0 ? (
                  <p className="text-sm text-neutral-500">No active projects.</p>
                ) : (
                  <ul className="space-y-3">
                    {d.projects.map((p) => {
                      const percent = Math.round(p.progress * 100);
                      return (
                        <li
                          key={p.id}
                          className="grid grid-cols-[minmax(7rem,12rem)_1fr_auto] items-center gap-3"
                        >
                          <Link
                            to={`/w/${workspace.slug}/projects/${p.id}`}
                            className="truncate text-sm hover:underline"
                          >
                            {p.name}
                          </Link>
                          <span
                            className="h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800"
                            role="progressbar"
                            aria-label={`${p.name} progress`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={percent}
                          >
                            <span
                              className="block h-full rounded-full"
                              style={{ width: `${percent}%`, backgroundColor: 'var(--series-1)' }}
                            />
                          </span>
                          <span className="text-right text-sm tabular-nums">
                            <span className="font-medium">{percent}%</span>
                            <span className="ml-1.5 text-xs text-neutral-500">
                              {p.done}/{p.total}
                            </span>
                            {p.overdue > 0 && (
                              <span className="ml-2 inline-flex items-center gap-0.5 text-xs font-medium text-red-600 dark:text-red-400">
                                <AlertCircle className="size-3" aria-hidden />
                                {p.overdue} overdue
                              </span>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
              <Card title="Open tasks by priority">
                <BarRows
                  unit="open tasks"
                  rows={d.byPriority.map((p) => ({
                    key: p.priority,
                    label: (
                      <span className="inline-flex items-center gap-1.5">
                        <PriorityIcon priority={p.priority} className="size-3.5" />
                        {PRIORITY_LABELS[p.priority]}
                      </span>
                    ),
                    text: PRIORITY_LABELS[p.priority],
                    value: p.count,
                  }))}
                />
              </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
              <Card title="Workload">
                <BarRows
                  unit="open tasks"
                  emptyText="Nobody has open tasks assigned."
                  rows={d.workload.map((w) => ({
                    key: w.user.id,
                    label: (
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <Avatar name={w.user.name} id={w.user.id} size="sm" />
                        <span className="truncate">{w.user.name}</span>
                      </span>
                    ),
                    text: w.user.name,
                    value: w.open,
                    note:
                      w.overdue > 0 ? (
                        <span className="inline-flex items-center gap-0.5 font-medium text-red-600 dark:text-red-400">
                          <AlertCircle className="size-3" aria-hidden />
                          {w.overdue} overdue
                        </span>
                      ) : undefined,
                  }))}
                />
              </Card>
              <Card title="Most overdue">
                <TaskList
                  tasks={d.overdueTasks}
                  slug={workspace.slug}
                  empty="Nothing is overdue."
                />
              </Card>
              <Card title="Up next for you">
                <TaskList
                  tasks={d.myTasks}
                  slug={workspace.slug}
                  empty="No open tasks are assigned to you."
                />
              </Card>
            </div>

            <Card title="Recent activity">
              <RecentActivity workspaceId={workspace.id} projectId={projectId} />
            </Card>
          </>
        )}
      </div>
    </>
  );
}
