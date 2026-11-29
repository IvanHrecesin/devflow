import {
  canDeleteTask,
  PRIORITIES,
  TASK_STATUSES,
  type LabelItem,
  type Priority,
  type TaskDetail,
  type TaskStatus,
  type UpdateTaskInput,
} from '@devflow/shared';
import { Check, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ErrorState } from '../../components/ErrorState';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { SelectField } from '../../components/ui/Field';
import { LoadingBlock } from '../../components/ui/Spinner';
import { errorMessage } from '../../lib/api/client';
import { cn } from '../../lib/cn';
import { useSession } from '../auth/use-session';
import { useCurrentWorkspace } from '../workspaces/current-workspace';
import { formatDate, PRIORITY_LABELS, STATUS_LABELS } from './task-meta';
import { TaskAttachments, TaskComments, TaskHistory } from './TaskCollaboration';
import {
  useAllMembers,
  useCreateLabel,
  useDeleteTask,
  useLabels,
  useTask,
  useUpdateTask,
} from './tasks-api';

const LABEL_COLOURS = ['#ef4444', '#f59e0b', '#10b981', '#0ea5e9', '#6366f1', '#a855f7', '#ec4899'];

const inputClass =
  'w-full rounded-md border border-neutral-300 bg-white px-2.5 text-sm shadow-xs focus:outline-2 focus:outline-offset-0 focus:outline-accent-500 disabled:bg-neutral-50 disabled:text-neutral-500 dark:border-neutral-700 dark:bg-neutral-900 dark:disabled:bg-neutral-800';

function Row({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[7rem_1fr] items-center gap-3">
      <label htmlFor={htmlFor} className="text-sm text-neutral-500 dark:text-neutral-400">
        {label}
      </label>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A text input that saves on blur or Enter, and reverts on Escape. */
function InlineText({
  value,
  onSave,
  disabled,
  ...props
}: {
  value: string;
  onSave: (value: string) => void;
  disabled: boolean;
  id?: string;
  'aria-label'?: string;
  className?: string;
  type?: string;
  min?: number;
  max?: number;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  // Follow saves and real-time updates of the underlying value.
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    setSynced(value);
    setDraft(value);
  }
  const commit = () => {
    if (draft !== value) onSave(draft);
  };
  return (
    <input
      {...props}
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.stopPropagation(); // keep the panel open
          setDraft(value);
        }
      }}
    />
  );
}

function LabelPicker({
  selected,
  disabled,
  onChange,
}: {
  selected: string[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
}) {
  const workspace = useCurrentWorkspace();
  const labels = useLabels(workspace.id);
  const createLabel = useCreateLabel(workspace.id);
  const [name, setName] = useState('');

  const toggle = (label: LabelItem) =>
    onChange(
      selected.includes(label.id)
        ? selected.filter((id) => id !== label.id)
        : [...selected, label.id],
    );

  if (labels.isPending) return <p className="text-sm text-neutral-500">Loading labels…</p>;
  if (labels.isError) return <p className="text-sm text-red-600">{errorMessage(labels.error)}</p>;

  return (
    <div className="space-y-2">
      <ul className="flex flex-wrap gap-1.5" aria-label="Labels">
        {labels.data.map((label) => {
          const on = selected.includes(label.id);
          return (
            <li key={label.id}>
              <button
                type="button"
                disabled={disabled}
                aria-pressed={on}
                onClick={() => toggle(label)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors disabled:cursor-not-allowed',
                  on
                    ? 'border-neutral-800 bg-neutral-800 text-white dark:border-neutral-200 dark:bg-neutral-200 dark:text-neutral-900'
                    : 'border-neutral-300 text-neutral-600 hover:border-neutral-400 dark:border-neutral-700 dark:text-neutral-300',
                )}
              >
                <span className="size-1.5 rounded-full" style={{ backgroundColor: label.color }} />
                {label.name}
                {on && <Check className="size-3" aria-hidden />}
              </button>
            </li>
          );
        })}
        {labels.data.length === 0 && <li className="text-sm text-neutral-500">No labels yet.</li>}
      </ul>
      {!disabled && (
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = name.trim();
            if (!trimmed) return;
            const color = LABEL_COLOURS[labels.data.length % LABEL_COLOURS.length] ?? '#6366f1';
            createLabel.mutate(
              { name: trimmed, color },
              {
                onSuccess: ({ label }) => {
                  setName('');
                  onChange([...selected, label.id]);
                },
              },
            );
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            placeholder="New label"
            aria-label="New label name"
            className={cn(inputClass, 'h-8')}
          />
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            loading={createLabel.isPending}
            aria-label="Create label"
          >
            <Plus className="size-4" aria-hidden />
          </Button>
        </form>
      )}
      {createLabel.isError && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {errorMessage(createLabel.error)}
        </p>
      )}
    </div>
  );
}

function TaskEditor({ task, onClose }: { task: TaskDetail; onClose: () => void }) {
  const workspace = useCurrentWorkspace();
  const session = useSession();
  const update = useUpdateTask(workspace.id, task.id);
  const remove = useDeleteTask(workspace.id);
  const members = useAllMembers(workspace.id);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ids = {
    status: useId(),
    priority: useId(),
    assignee: useId(),
    due: useId(),
    estimate: useId(),
    description: useId(),
  };
  const readOnly = task.project.archived;
  const canDelete =
    !readOnly && canDeleteTask(workspace.role, task.reporter.id === session?.user.id);

  const save = (input: UpdateTaskInput) => update.mutate(input);
  const [description, setDescription] = useState(task.description ?? '');
  const [syncedDescription, setSyncedDescription] = useState(task.description);
  if (task.description !== syncedDescription) {
    setSyncedDescription(task.description);
    setDescription(task.description ?? '');
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-neutral-200 px-5 py-3 dark:border-neutral-800">
        <span className="text-sm font-medium text-neutral-500 tabular-nums">{task.key}</span>
        <span className="truncate text-sm text-neutral-400">· {task.project.name}</span>
        <span className="ml-auto flex items-center gap-1">
          {update.isPending && <span className="text-xs text-neutral-500">Saving…</span>}
          {canDelete && (
            <Button
              variant="ghost"
              size="sm"
              aria-label="Delete task"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
          )}
          <Button variant="ghost" size="sm" aria-label="Close task" onClick={onClose}>
            <X className="size-4" aria-hidden />
          </Button>
        </span>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
        {readOnly && <Alert>This project is archived, so its tasks are read-only.</Alert>}
        {update.isError && <Alert tone="error">{errorMessage(update.error)}</Alert>}

        <InlineText
          aria-label="Title"
          value={task.title}
          disabled={readOnly}
          onSave={(title) => title.trim() && save({ title: title.trim() })}
          className="w-full rounded-md border border-transparent bg-transparent px-1.5 py-1 text-lg font-semibold hover:border-neutral-300 focus:border-neutral-300 focus:outline-2 focus:outline-accent-500 disabled:hover:border-transparent dark:hover:border-neutral-700"
        />

        <div className="space-y-3">
          <Row label="Status" htmlFor={ids.status}>
            <SelectField
              id={ids.status}
              label="Status"
              hideLabel
              className="w-full"
              value={task.status}
              disabled={readOnly}
              onChange={(e) => save({ status: e.target.value as TaskStatus })}
            >
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </SelectField>
          </Row>
          <Row label="Priority" htmlFor={ids.priority}>
            <SelectField
              id={ids.priority}
              label="Priority"
              hideLabel
              className="w-full"
              value={task.priority}
              disabled={readOnly}
              onChange={(e) => save({ priority: e.target.value as Priority })}
            >
              {[...PRIORITIES].reverse().map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </SelectField>
          </Row>
          <Row label="Assignee" htmlFor={ids.assignee}>
            <SelectField
              id={ids.assignee}
              label="Assignee"
              hideLabel
              className="w-full"
              value={task.assignee?.id ?? ''}
              disabled={readOnly || members.isPending}
              onChange={(e) => save({ assigneeId: e.target.value || null })}
            >
              <option value="">Unassigned</option>
              {/* Keep the current assignee selectable even before the list loads. */}
              {task.assignee && !members.data?.some((m) => m.userId === task.assignee?.id) && (
                <option value={task.assignee.id}>{task.assignee.name}</option>
              )}
              {members.data?.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </SelectField>
          </Row>
          <Row label="Due date" htmlFor={ids.due}>
            <div className="flex gap-1.5">
              <input
                id={ids.due}
                type="date"
                value={task.dueDate ?? ''}
                disabled={readOnly}
                onChange={(e) => save({ dueDate: e.target.value || null })}
                className={cn(inputClass, 'h-9')}
              />
              {task.dueDate && !readOnly && (
                <Button variant="ghost" size="sm" onClick={() => save({ dueDate: null })}>
                  Clear
                </Button>
              )}
            </div>
          </Row>
          <Row label="Estimate" htmlFor={ids.estimate}>
            <InlineText
              id={ids.estimate}
              type="number"
              min={0}
              max={100}
              placeholder="Points"
              value={task.estimate === null ? '' : String(task.estimate)}
              disabled={readOnly}
              onSave={(raw) => {
                const value = raw.trim() === '' ? null : Number(raw);
                if (value === null || (Number.isInteger(value) && value >= 0 && value <= 100)) {
                  save({ estimate: value });
                }
              }}
              className={cn(inputClass, 'h-9 w-28')}
            />
          </Row>
          <Row label="Labels">
            <LabelPicker
              selected={task.labels.map((l) => l.id)}
              disabled={readOnly}
              onChange={(labelIds) => save({ labelIds })}
            />
          </Row>
        </div>

        <div className="space-y-1.5">
          <label htmlFor={ids.description} className="text-sm font-medium">
            Description
          </label>
          <textarea
            id={ids.description}
            value={description}
            disabled={readOnly}
            rows={6}
            maxLength={20_000}
            placeholder="Add more detail…"
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => {
              const next = description.trim() === '' ? null : description;
              if (next !== task.description) save({ description: next });
            }}
            className={cn(inputClass, 'py-2 leading-relaxed')}
          />
        </div>

        <TaskAttachments taskId={task.id} readOnly={readOnly} />
        <TaskComments taskId={task.id} readOnly={readOnly} />
        <TaskHistory taskId={task.id} />

        <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 border-t border-neutral-200 pt-4 text-sm dark:border-neutral-800">
          <dt className="text-neutral-500">Reporter</dt>
          <dd>{task.reporter.name}</dd>
          <dt className="text-neutral-500">Created</dt>
          <dd>{formatDate(task.createdAt)}</dd>
          <dt className="text-neutral-500">Updated</dt>
          <dd>{formatDate(task.updatedAt)}</dd>
          {task.completedAt && (
            <>
              <dt className="text-neutral-500">Completed</dt>
              <dd>{formatDate(task.completedAt)}</dd>
            </>
          )}
        </dl>
      </div>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${task.key}?`}
        description="The task, its comments and attachments are deleted. The activity feed keeps a record."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() =>
                remove.mutate(
                  { id: task.id, projectId: task.projectId },
                  {
                    onSuccess: () => {
                      setConfirmDelete(false);
                      onClose();
                    },
                  },
                )
              }
            >
              Delete task
            </Button>
          </>
        }
      >
        {remove.isError && <Alert tone="error">{errorMessage(remove.error)}</Alert>}
      </Dialog>
    </div>
  );
}

/** Side panel for one task, opened via `?task=<id>` so the URL can be shared. */
export function TaskPanel({ taskId, onClose }: { taskId: string | null; onClose: () => void }) {
  const workspace = useCurrentWorkspace();
  const task = useTask(workspace.id, taskId);
  const ref = useRef<HTMLDialogElement>(null);
  const open = taskId !== null;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={task.data ? `${task.data.key}: ${task.data.title}` : 'Task'}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-xl border-l border-neutral-200 bg-white p-0 text-neutral-900 shadow-2xl backdrop:bg-neutral-950/30 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-100"
    >
      {open &&
        (task.isPending ? (
          <LoadingBlock label="Loading task" />
        ) : task.isError ? (
          <ErrorState
            error={task.error}
            title="Could not open this task"
            onRetry={() => void task.refetch()}
            action={
              <Button variant="ghost" size="sm" onClick={onClose}>
                Close
              </Button>
            }
          />
        ) : (
          <TaskEditor key={task.data.id} task={task.data} onClose={onClose} />
        ))}
    </dialog>
  );
}
