import type { TaskItem } from '@devflow/shared';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CalendarDays, MessageSquare } from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { cn } from '../../lib/cn';
import { PriorityIcon } from './PriorityIcon';
import { formatDue, isOverdue } from './task-meta';

/** The visual card, used both in the column and as the drag overlay. */
export function TaskCardBody({ task, dragging = false }: { task: TaskItem; dragging?: boolean }) {
  const overdue = isOverdue(task.dueDate, task.status);
  return (
    <div
      className={cn(
        'rounded-md border border-neutral-200 bg-white p-3 text-left shadow-xs transition-shadow dark:border-neutral-800 dark:bg-neutral-900',
        dragging && 'rotate-1 shadow-lg ring-1 ring-accent-500/40',
      )}
    >
      <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
        <PriorityIcon priority={task.priority} className="size-3.5" />
        <span className="font-medium tabular-nums">{task.key}</span>
        {task.assignee && (
          <span className="ml-auto" title={`Assigned to ${task.assignee.name}`}>
            <Avatar name={task.assignee.name} id={task.assignee.id} size="sm" />
          </span>
        )}
      </div>
      <p className="mt-1.5 text-sm leading-snug font-medium break-words text-neutral-900 dark:text-neutral-100">
        {task.title}
      </p>
      {(task.labels.length > 0 ||
        task.dueDate ||
        task.commentCount > 0 ||
        task.estimate !== null) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          {task.labels.map((label) => (
            <span
              key={label.id}
              className="inline-flex items-center gap-1 rounded-full border border-neutral-200 px-1.5 py-0.5 text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
            >
              <span className="size-1.5 rounded-full" style={{ backgroundColor: label.color }} />
              {label.name}
            </span>
          ))}
          {task.dueDate && (
            <span
              className={cn(
                'inline-flex items-center gap-1',
                overdue ? 'font-medium text-red-600 dark:text-red-400' : 'text-neutral-500',
              )}
            >
              <CalendarDays className="size-3" aria-hidden />
              <span>
                {overdue && <span className="sr-only">Overdue, due </span>}
                {formatDue(task.dueDate)}
              </span>
            </span>
          )}
          {task.estimate !== null && (
            <span className="text-neutral-500" title="Estimate (points)">
              {task.estimate} pt
            </span>
          )}
          {task.commentCount > 0 && (
            <span className="ml-auto inline-flex items-center gap-1 text-neutral-500">
              <MessageSquare className="size-3" aria-hidden />
              {task.commentCount}
              <span className="sr-only">comments</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * A draggable card. It is a button: Enter opens the task; Space picks it up
 * for keyboard dragging (arrow keys move, Space drops, Escape cancels).
 */
export function SortableTaskCard({
  task,
  disabled,
  onOpen,
}: {
  task: TaskItem;
  disabled: boolean;
  onOpen: (task: TaskItem) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { status: task.status },
    disabled,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(isDragging && 'opacity-40')}
    >
      <div
        {...attributes}
        {...listeners}
        role="button"
        aria-roledescription={disabled ? undefined : 'draggable task'}
        aria-label={`${task.key}: ${task.title}`}
        onClick={() => onOpen(task)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onOpen(task);
            return;
          }
          listeners?.onKeyDown?.(e);
        }}
        className="block w-full cursor-pointer rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-500 hover:[&>div]:border-neutral-300 dark:hover:[&>div]:border-neutral-700"
      >
        <TaskCardBody task={task} />
      </div>
    </li>
  );
}
