import type { ProjectItem } from '@devflow/shared';
import { AlertCircle, FolderKanban, Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ErrorState } from '../../components/ErrorState';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { LoadingBlock } from '../../components/ui/Spinner';
import { PageHeader } from '../../layouts/AppShell';
import { cn } from '../../lib/cn';
import { formatDate, PROJECT_STATUS_LABELS } from '../tasks/task-meta';
import { useCurrentWorkspace } from '../workspaces/current-workspace';
import { ProjectFormDialog } from './ProjectFormDialog';
import { useProjects, type ArchivedFilter } from './projects-api';

function ProjectCard({ project, slug }: { project: ProjectItem; slug: string }) {
  const { total, done, overdue } = project.taskCounts;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <li>
      <Link
        to={`/w/${slug}/projects/${project.id}`}
        className="flex h-full flex-col rounded-lg border border-neutral-200 bg-white p-4 transition-colors hover:border-neutral-300 hover:shadow-sm dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-neutral-700"
      >
        <div className="flex items-start gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-accent-50 text-xs font-semibold text-accent-700 dark:bg-accent-500/15 dark:text-accent-400">
            {project.key.slice(0, 3)}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold">{project.name}</h2>
            <p className="text-xs text-neutral-500">{project.key}</p>
          </div>
          <Badge>{PROJECT_STATUS_LABELS[project.status]}</Badge>
        </div>
        {project.description && (
          <p className="mt-3 line-clamp-2 text-sm text-neutral-600 dark:text-neutral-400">
            {project.description}
          </p>
        )}
        <div className="mt-auto pt-4">
          <div className="flex items-baseline justify-between text-xs text-neutral-500">
            <span>
              {done} of {total} done
            </span>
            <span className="font-medium text-neutral-700 tabular-nums dark:text-neutral-300">
              {percent}%
            </span>
          </div>
          <div
            className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800"
            role="progressbar"
            aria-label={`${project.name} progress`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div className="h-full rounded-full bg-accent-500" style={{ width: `${percent}%` }} />
          </div>
          <div className="mt-3 flex items-center gap-3 text-xs text-neutral-500">
            <span className="inline-flex items-center gap-1">
              <Users className="size-3.5" aria-hidden />
              {project.memberCount}
              <span className="sr-only">team members</span>
            </span>
            {overdue > 0 && (
              <span className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400">
                <AlertCircle className="size-3.5" aria-hidden />
                {overdue} overdue
              </span>
            )}
            {project.targetDate && (
              <span className="ml-auto">Target {formatDate(project.targetDate)}</span>
            )}
          </div>
        </div>
      </Link>
    </li>
  );
}

export function ProjectsPage() {
  const workspace = useCurrentWorkspace();
  const [archived, setArchived] = useState<ArchivedFilter>('false');
  const [creating, setCreating] = useState(false);
  const projects = useProjects(workspace.id, archived);
  const items = projects.data?.pages.flatMap((p) => p.items) ?? [];

  const tab = (value: ArchivedFilter, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={archived === value}
      onClick={() => setArchived(value)}
      className={cn(
        'rounded-md px-2.5 py-1 text-sm',
        archived === value
          ? 'bg-neutral-200/70 font-medium dark:bg-neutral-800'
          : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100',
      )}
    >
      {label}
    </button>
  );

  return (
    <>
      <PageHeader
        title="Projects"
        description={`Everything ${workspace.name} is working on.`}
        actions={
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setCreating(true)}>
            New project
          </Button>
        }
      />
      <div className="px-4 py-6 sm:px-8">
        <div role="tablist" aria-label="Project state" className="mb-4 flex gap-1">
          {tab('false', 'Active')}
          {tab('true', 'Archived')}
        </div>
        {projects.isPending ? (
          <LoadingBlock label="Loading projects" />
        ) : projects.isError ? (
          <ErrorState error={projects.error} onRetry={() => void projects.refetch()} />
        ) : items.length === 0 ? (
          archived === 'true' ? (
            <EmptyState
              title="No archived projects"
              description="Archived projects show up here."
            />
          ) : (
            <EmptyState
              icon={<FolderKanban className="size-6" />}
              title="No projects yet"
              description="Create a project to get a board for its tasks."
              action={
                <Button
                  icon={<Plus className="size-4" aria-hidden />}
                  onClick={() => setCreating(true)}
                >
                  New project
                </Button>
              }
            />
          )
        ) : (
          <>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((project) => (
                <ProjectCard key={project.id} project={project} slug={workspace.slug} />
              ))}
            </ul>
            {projects.hasNextPage && (
              <div className="mt-4 text-center">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={projects.isFetchingNextPage}
                  onClick={() => void projects.fetchNextPage()}
                >
                  Load more
                </Button>
              </div>
            )}
          </>
        )}
      </div>
      <ProjectFormDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}
