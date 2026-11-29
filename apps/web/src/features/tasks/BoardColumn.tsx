import type { TaskItem, TaskStatus } from '@devflow/shared';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Spinner } from '../../components/ui/Spinner';
import { errorMessage } from '../../lib/api/client';
import { cn } from '../../lib/cn';
import { columnId } from './board-model';
import { STATUS_DOT, STATUS_LABELS } from './task-meta';
import { SortableTaskCard } from './TaskCard';

function QuickAdd({
  status,
  onCreate,
}: {
  status: TaskStatus;
  onCreate: (title: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-neutral-500 hover:bg-neutral-200/60 hover:text-neutral-800 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
      >
        <Plus className="size-4" aria-hidden />
        Add task<span className="sr-only"> to {STATUS_LABELS[status]}</span>
      </button>
    );
  }

  const submit = () => {
    const trimmed = title.trim();
    if (!trimmed) {
      setOpen(false);
      return;
    }
    setBusy(true);
    setError(null);
    onCreate(trimmed)
      .then(() => setTitle(''))
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-1"
    >
      <div className="relative">
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setTitle('');
              setOpen(false);
            }
          }}
          onBlur={() => !title.trim() && setOpen(false)}
          maxLength={200}
          aria-label={`New task title in ${STATUS_LABELS[status]}`}
          placeholder="Task title, then Enter"
          disabled={busy}
          className="h-9 w-full rounded-md border border-neutral-300 bg-white px-2.5 text-sm shadow-xs focus:outline-2 focus:outline-offset-0 focus:outline-accent-500 dark:border-neutral-700 dark:bg-neutral-900"
        />
        {busy && <Spinner className="absolute top-2.5 right-2.5 size-4 text-neutral-400" />}
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </form>
  );
}

export function BoardColumn({
  status,
  tasks,
  readOnly,
  onOpen,
  onCreate,
}: {
  status: TaskStatus;
  tasks: TaskItem[];
  readOnly: boolean;
  onOpen: (task: TaskItem) => void;
  onCreate: (status: TaskStatus, title: string) => Promise<unknown>;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: columnId(status), data: { status } });
  const headingId = `column-${status}`;

  return (
    <section
      aria-labelledby={headingId}
      className="flex w-72 shrink-0 flex-col rounded-lg bg-neutral-100/80 dark:bg-neutral-900/60"
    >
      <h2
        id={headingId}
        className="flex items-center gap-2 px-3 pt-3 pb-2 text-sm font-medium text-neutral-700 dark:text-neutral-300"
      >
        <span className={cn('size-2 rounded-full', STATUS_DOT[status])} aria-hidden />
        {STATUS_LABELS[status]}
        <span className="ml-auto text-xs font-normal text-neutral-500 tabular-nums">
          {tasks.length}
          <span className="sr-only"> tasks</span>
        </span>
      </h2>
      <SortableContext
        id={columnId(status)}
        items={tasks.map((t) => t.id)}
        strategy={verticalListSortingStrategy}
      >
        <ul
          ref={setNodeRef}
          className={cn(
            'min-h-16 flex-1 space-y-2 overflow-y-auto px-2 pb-2 transition-colors',
            isOver && 'rounded-md bg-accent-50/60 dark:bg-accent-500/10',
          )}
        >
          {tasks.map((task) => (
            <SortableTaskCard key={task.id} task={task} disabled={readOnly} onOpen={onOpen} />
          ))}
          {tasks.length === 0 && (
            <li className="rounded-md border border-dashed border-neutral-300 px-3 py-4 text-center text-xs text-neutral-500 dark:border-neutral-700">
              {readOnly ? 'No tasks' : 'Drop tasks here'}
            </li>
          )}
        </ul>
      </SortableContext>
      {!readOnly && (
        <div className="px-2 pb-2">
          <QuickAdd status={status} onCreate={(title) => onCreate(status, title)} />
        </div>
      )}
    </section>
  );
}
