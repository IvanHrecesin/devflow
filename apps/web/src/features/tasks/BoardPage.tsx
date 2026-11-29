import {
  canEditProject,
  hasRoleAtLeast,
  PRIORITIES,
  type Priority,
  type TaskItem,
  type TaskStatus,
} from '@devflow/shared';
import { Archive, ArchiveRestore, ChevronLeft, Pencil, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ErrorState } from '../../components/ErrorState';
import { Alert } from '../../components/ui/Alert';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { SelectField } from '../../components/ui/Field';
import { LoadingBlock } from '../../components/ui/Spinner';
import { errorMessage } from '../../lib/api/client';
import { useSession } from '../auth/use-session';
import { ProjectFormDialog } from '../projects/ProjectFormDialog';
import { useProject, useSetArchived } from '../projects/projects-api';
import { useCurrentWorkspace } from '../workspaces/current-workspace';
import { Board } from './Board';
import { PRIORITY_LABELS, PROJECT_STATUS_LABELS } from './task-meta';
import { TaskPanel } from './TaskPanel';
import { useAllMembers, useBoard, useCreateTask, useMoveTask } from './tasks-api';

interface Filters {
  q: string;
  assignee: string; // '' = anyone, 'none', or a user id
  priority: '' | Priority;
}

function matches(task: TaskItem, filters: Filters): boolean {
  const q = filters.q.trim().toLowerCase();
  if (q && !task.title.toLowerCase().includes(q) && !task.key.toLowerCase().includes(q)) {
    return false;
  }
  if (filters.assignee === 'none' && task.assignee) return false;
  if (filters.assignee && filters.assignee !== 'none' && task.assignee?.id !== filters.assignee) {
    return false;
  }
  if (filters.priority && task.priority !== filters.priority) return false;
  return true;
}

export function BoardPage() {
  const { projectId = '' } = useParams();
  const workspace = useCurrentWorkspace();
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const project = useProject(workspace.id, projectId);
  const board = useBoard(workspace.id, projectId);
  const members = useAllMembers(workspace.id);
  const move = useMoveTask(workspace.id, projectId);
  const create = useCreateTask(workspace.id);
  const setArchived = useSetArchived(workspace.id, projectId);
  const [editing, setEditing] = useState(false);
  const [filters, setFilters] = useState<Filters>({ q: '', assignee: '', priority: '' });

  const visible = useMemo(
    () => (board.data ?? []).filter((t) => matches(t, filters)),
    [board.data, filters],
  );
  const filtered = filters.q !== '' || filters.assignee !== '' || filters.priority !== '';

  const openTask = (task: TaskItem) => setParams({ task: task.id });
  const closeTask = () => setParams({}, { replace: true });

  if (project.isPending) return <LoadingBlock label="Loading project" />;
  if (project.isError) {
    return (
      <ErrorState
        error={project.error}
        title="Could not open this project"
        onRetry={() => void project.refetch()}
        action={
          <Link
            to={`/w/${workspace.slug}/projects`}
            className="inline-flex h-8 items-center rounded-md px-2.5 text-sm font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            All projects
          </Link>
        }
      />
    );
  }

  const p = project.data;
  const archived = p.archivedAt !== null;
  const canEdit = !archived && canEditProject(workspace.role, p.isMember);
  const isAdmin = hasRoleAtLeast(workspace.role, 'ADMIN');

  return (
    <div className="flex h-[calc(100dvh-3rem)] flex-col md:h-dvh">
      <div className="border-b border-neutral-200 px-4 py-3 sm:px-8 dark:border-neutral-800">
        <Link
          to={`/w/${workspace.slug}/projects`}
          className="inline-flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
        >
          <ChevronLeft className="size-3.5" aria-hidden />
          Projects
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-lg font-semibold tracking-tight">{p.name}</h1>
          <Badge>{p.key}</Badge>
          <Badge>{PROJECT_STATUS_LABELS[p.status]}</Badge>
          {archived && (
            <Badge className="border-amber-300 text-amber-700 dark:text-amber-400">Archived</Badge>
          )}
          <div className="ml-auto flex items-center gap-2">
            {canEdit && (
              <Button
                variant="secondary"
                size="sm"
                icon={<Pencil className="size-3.5" aria-hidden />}
                onClick={() => setEditing(true)}
              >
                Edit
              </Button>
            )}
            {isAdmin && (
              <Button
                variant="secondary"
                size="sm"
                loading={setArchived.isPending}
                icon={
                  archived ? (
                    <ArchiveRestore className="size-3.5" aria-hidden />
                  ) : (
                    <Archive className="size-3.5" aria-hidden />
                  )
                }
                onClick={() => setArchived.mutate(!archived)}
              >
                {archived ? 'Unarchive' : 'Archive'}
              </Button>
            )}
          </div>
        </div>
        {p.description && (
          <p className="mt-1 max-w-3xl text-sm text-neutral-500 dark:text-neutral-400">
            {p.description}
          </p>
        )}
        {setArchived.isError && (
          <Alert tone="error" className="mt-2">
            {errorMessage(setArchived.error)}
          </Alert>
        )}
        {move.isError && (
          <Alert tone="error" className="mt-2">
            The task could not be moved: {errorMessage(move.error)} The board has been refreshed.
          </Alert>
        )}

        <div
          className="mt-3 flex flex-wrap items-center gap-2"
          role="search"
          aria-label="Filter tasks"
        >
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-neutral-400"
              aria-hidden
            />
            <input
              type="search"
              value={filters.q}
              onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
              placeholder="Filter by title or key"
              aria-label="Filter by title or key"
              className="h-8 w-56 rounded-md border border-neutral-300 bg-white pr-2 pl-8 text-sm focus:outline-2 focus:outline-offset-0 focus:outline-accent-500 dark:border-neutral-700 dark:bg-neutral-900"
            />
          </div>
          <SelectField
            label="Assignee"
            hideLabel
            className="h-8 w-40 py-0"
            value={filters.assignee}
            onChange={(e) => setFilters((f) => ({ ...f, assignee: e.target.value }))}
          >
            <option value="">Anyone</option>
            {session && <option value={session.user.id}>Me</option>}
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
            label="Priority"
            hideLabel
            className="h-8 w-36 py-0"
            value={filters.priority}
            onChange={(e) =>
              setFilters((f) => ({ ...f, priority: e.target.value as Filters['priority'] }))
            }
          >
            <option value="">Any priority</option>
            {[...PRIORITIES].reverse().map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </SelectField>
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilters({ q: '', assignee: '', priority: '' })}
            >
              Clear filters
            </Button>
          )}
          {filtered && board.data && (
            <span className="text-xs text-neutral-500" role="status">
              Showing {visible.length} of {board.data.length}
            </span>
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col pt-4">
        {board.isPending ? (
          <div className="px-8">
            <LoadingBlock label="Loading board" />
          </div>
        ) : board.isError ? (
          <ErrorState error={board.error} onRetry={() => void board.refetch()} />
        ) : (
          <Board
            tasks={visible}
            readOnly={archived}
            onOpen={openTask}
            onMove={(m) => move.mutate(m)}
            onCreate={(status: TaskStatus, title: string) =>
              create.mutateAsync({ projectId, title, status })
            }
          />
        )}
      </div>

      <TaskPanel taskId={params.get('task')} onClose={closeTask} />
      {canEdit && (
        <ProjectFormDialog open={editing} onClose={() => setEditing(false)} project={p} />
      )}
    </div>
  );
}
