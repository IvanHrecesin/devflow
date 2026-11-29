import { PRIORITIES, TASK_STATUSES, type TaskSort } from '@devflow/shared';
import { Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ErrorState } from '../../components/ErrorState';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { SelectField, TextField } from '../../components/ui/Field';
import { LoadingBlock } from '../../components/ui/Spinner';
import { PageHeader } from '../../layouts/AppShell';
import { cn } from '../../lib/cn';
import { useSession } from '../auth/use-session';
import { useProjects } from '../projects/projects-api';
import { PriorityIcon } from '../tasks/PriorityIcon';
import {
  formatDue,
  isOverdue,
  PRIORITY_LABELS,
  STATUS_DOT,
  STATUS_LABELS,
  todayUtc,
} from '../tasks/task-meta';
import { useAllMembers, useLabels } from '../tasks/tasks-api';
import { useCurrentWorkspace } from '../workspaces/current-workspace';
import { useTaskSearch, type SearchParams } from './search-api';

/** URL parameters the page understands; they map 1:1 onto the API's filters. */
const KEYS = [
  'q',
  'projectId',
  'status',
  'priority',
  'assignee',
  'labelId',
  'dueFrom',
  'dueTo',
  'overdue',
  'includeArchived',
  'sort',
] as const;

const SORT_LABELS: Record<TaskSort, string> = {
  newest: 'Newest first',
  updated: 'Recently updated',
  due: 'Due date',
  priority: 'Priority',
  position: 'Board order',
};

const plusDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

export function SearchPage() {
  const workspace = useCurrentWorkspace();
  const session = useSession();
  const [urlParams, setUrlParams] = useSearchParams();
  const members = useAllMembers(workspace.id);
  const labels = useLabels(workspace.id);
  const projects = useProjects(workspace.id, 'false');
  const projectList = projects.data?.pages.flatMap((p) => p.items) ?? [];

  const params: SearchParams = useMemo(() => {
    const result: SearchParams = {};
    for (const key of KEYS) {
      const value = urlParams.get(key);
      if (value) result[key] = value;
    }
    return result;
  }, [urlParams]);
  const results = useTaskSearch(workspace.id, params);
  const items = results.data?.pages.flatMap((p) => p.items) ?? [];

  const set = (key: (typeof KEYS)[number], value: string) =>
    setUrlParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  // Debounce typing into the URL (and so into the request).
  const [text, setText] = useState(params.q ?? '');
  useEffect(() => {
    const handle = setTimeout(() => {
      const value = text.trim();
      setUrlParams(
        (current) => {
          if ((current.get('q') ?? '') === value) return current;
          const next = new URLSearchParams(current);
          if (value) next.set('q', value);
          else next.delete('q');
          return next;
        },
        { replace: true },
      );
    }, 300);
    return () => clearTimeout(handle);
  }, [text, setUrlParams]);

  const duePreset =
    params.overdue === 'true'
      ? 'overdue'
      : params.dueFrom === todayUtc() && params.dueTo === plusDays(7)
        ? 'week'
        : params.dueFrom || params.dueTo
          ? 'custom'
          : '';
  const filtered = Object.keys(params).some((k) => k !== 'sort');

  return (
    <>
      <PageHeader title="Search" description="Find tasks across every project in this workspace." />
      <div className="space-y-5 px-4 py-6 sm:px-8">
        <form
          role="search"
          aria-label="Task filters"
          onSubmit={(e) => e.preventDefault()}
          className="space-y-3"
        >
          <div className="relative max-w-xl">
            <Search
              className="pointer-events-none absolute top-2.5 left-3 size-4 text-neutral-400"
              aria-hidden
            />
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Search titles, descriptions or a key like WEB-12"
              aria-label="Search text"
              className="h-9 w-full rounded-md border border-neutral-300 bg-white pr-3 pl-9 text-sm shadow-xs focus:outline-2 focus:outline-offset-0 focus:outline-accent-500 dark:border-neutral-700 dark:bg-neutral-900"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
            <SelectField
              label="Project"
              value={params.projectId ?? ''}
              onChange={(e) => set('projectId', e.target.value)}
            >
              <option value="">All projects</option>
              {projectList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Status"
              value={params.status ?? ''}
              onChange={(e) => set('status', e.target.value)}
            >
              <option value="">Any status</option>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
              <option value="BACKLOG,TODO,IN_PROGRESS,IN_REVIEW">Not done</option>
            </SelectField>
            <SelectField
              label="Priority"
              value={params.priority ?? ''}
              onChange={(e) => set('priority', e.target.value)}
            >
              <option value="">Any priority</option>
              {[...PRIORITIES].reverse().map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Assignee"
              value={params.assignee ?? ''}
              onChange={(e) => set('assignee', e.target.value)}
            >
              <option value="">Anyone</option>
              <option value="me">Me</option>
              <option value="none">Unassigned</option>
              {members.data
                ?.filter((m) => m.userId !== session?.user.id)
                .map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
            </SelectField>
            <SelectField
              label="Label"
              value={params.labelId ?? ''}
              onChange={(e) => set('labelId', e.target.value)}
            >
              <option value="">Any label</option>
              {labels.data?.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Due"
              value={duePreset}
              onChange={(e) => {
                const preset = e.target.value;
                setUrlParams(
                  (current) => {
                    const next = new URLSearchParams(current);
                    for (const k of ['overdue', 'dueFrom', 'dueTo']) next.delete(k);
                    if (preset === 'overdue') next.set('overdue', 'true');
                    if (preset === 'week') {
                      next.set('dueFrom', todayUtc());
                      next.set('dueTo', plusDays(7));
                    }
                    if (preset === 'custom') next.set('dueFrom', todayUtc());
                    return next;
                  },
                  { replace: true },
                );
              }}
            >
              <option value="">Any time</option>
              <option value="overdue">Overdue</option>
              <option value="week">Next 7 days</option>
              <option value="custom">Custom range…</option>
            </SelectField>
          </div>
          {duePreset === 'custom' && (
            <div className="flex flex-wrap gap-3">
              <TextField
                label="Due from"
                type="date"
                value={params.dueFrom ?? ''}
                onChange={(e) => set('dueFrom', e.target.value)}
              />
              <TextField
                label="Due to"
                type="date"
                value={params.dueTo ?? ''}
                onChange={(e) => set('dueTo', e.target.value)}
              />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-4">
            <SelectField
              label="Sort by"
              hideLabel
              className="h-8 w-48 py-0"
              value={params.sort ?? 'newest'}
              onChange={(e) => set('sort', e.target.value === 'newest' ? '' : e.target.value)}
            >
              {(['newest', 'updated', 'due', 'priority'] as const).map((s) => (
                <option key={s} value={s}>
                  {SORT_LABELS[s]}
                </option>
              ))}
            </SelectField>
            <label className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
              <input
                type="checkbox"
                checked={params.includeArchived === 'true'}
                onChange={(e) => set('includeArchived', e.target.checked ? 'true' : '')}
                className="accent-accent-600"
              />
              Include archived projects
            </label>
            {filtered && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setText('');
                  setUrlParams({}, { replace: true });
                }}
              >
                Clear all
              </Button>
            )}
          </div>
        </form>

        <section aria-label="Results" aria-busy={results.isFetching}>
          {results.isPending ? (
            <LoadingBlock label="Searching" />
          ) : results.isError ? (
            <ErrorState error={results.error} onRetry={() => void results.refetch()} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={<Search className="size-6" />}
              title="No tasks match"
              description={
                filtered
                  ? 'Try fewer filters or different words.'
                  : 'This workspace has no tasks yet.'
              }
            />
          ) : (
            <>
              <p className="mb-2 text-sm text-neutral-500" role="status">
                {items.length}
                {results.hasNextPage ? '+' : ''} {items.length === 1 ? 'task' : 'tasks'}
              </p>
              <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white dark:divide-neutral-800 dark:border-neutral-800 dark:bg-neutral-900">
                {items.map((t) => {
                  const overdue = isOverdue(t.dueDate, t.status);
                  return (
                    <li key={t.id}>
                      <Link
                        to={`/w/${workspace.slug}/tasks/${t.id}`}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
                      >
                        <PriorityIcon priority={t.priority} className="shrink-0" />
                        <span className="w-16 shrink-0 text-xs font-medium text-neutral-500 tabular-nums">
                          {t.key}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
                        <span className="hidden shrink-0 items-center gap-1.5 text-xs text-neutral-500 sm:flex">
                          <span
                            className={cn('size-2 rounded-full', STATUS_DOT[t.status])}
                            aria-hidden
                          />
                          {STATUS_LABELS[t.status]}
                        </span>
                        {t.dueDate && (
                          <span
                            className={cn(
                              'hidden w-20 shrink-0 text-right text-xs md:block',
                              overdue
                                ? 'font-medium text-red-600 dark:text-red-400'
                                : 'text-neutral-500',
                            )}
                          >
                            {overdue && <span className="sr-only">Overdue, </span>}
                            {formatDue(t.dueDate)}
                          </span>
                        )}
                        {t.assignee ? (
                          <span title={t.assignee.name}>
                            <Avatar name={t.assignee.name} id={t.assignee.id} size="sm" />
                          </span>
                        ) : (
                          <span className="size-6" aria-hidden />
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {results.hasNextPage && (
                <div className="mt-3 text-center">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={results.isFetchingNextPage}
                    onClick={() => void results.fetchNextPage()}
                  >
                    Load more
                  </Button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
