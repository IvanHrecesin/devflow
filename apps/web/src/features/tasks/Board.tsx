import { TASK_STATUSES, type TaskItem, type TaskStatus } from '@devflow/shared';
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type ClientRect,
  type KeyboardCoordinateGetter,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { useMemo, useState } from 'react';
import { BoardColumn } from './BoardColumn';
import { anchorFor, columnId, statusFromColumnId, toColumns, type Columns } from './board-model';
import { STATUS_LABELS } from './task-meta';
import { TaskCardBody } from './TaskCard';

interface BoardProps {
  tasks: TaskItem[];
  readOnly: boolean;
  onMove: (move: { taskId: string; status: TaskStatus; afterTaskId: string | null }) => void;
  onOpen: (task: TaskItem) => void;
  onCreate: (status: TaskStatus, title: string) => Promise<unknown>;
}

/**
 * Keyboard dragging across columns: Left/Right jump to the top of the
 * neighbouring column; Up/Down keep the default (reorder within a column).
 * The default getter alone only knows a single list.
 */
const boardKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  if (event.code !== 'ArrowLeft' && event.code !== 'ArrowRight') {
    return sortableKeyboardCoordinates(event, args);
  }
  const { collisionRect, droppableRects } = args.context;
  if (!collisionRect) return undefined;
  const columns = TASK_STATUSES.map((status) => droppableRects.get(columnId(status))).filter(
    (rect): rect is ClientRect => rect !== undefined,
  );
  const centre = collisionRect.left + collisionRect.width / 2;
  const current = columns.findIndex((rect) => centre >= rect.left && centre <= rect.right);
  const target = columns[current + (event.code === 'ArrowRight' ? 1 : -1)];
  if (current < 0 || !target) return undefined;
  event.preventDefault();
  return { x: target.left + (target.width - collisionRect.width) / 2, y: target.top + 4 };
};

function findStatus(columns: Columns, id: string): TaskStatus | null {
  const fromColumn = statusFromColumnId(id);
  if (fromColumn) return fromColumn;
  return TASK_STATUSES.find((status) => columns[status].some((t) => t.id === id)) ?? null;
}

/**
 * Kanban board. While dragging, a local copy of the columns follows the
 * pointer (so cards make room across columns); on drop the final slot is
 * turned into an `afterTaskId` anchor and handed to `onMove`, which saves it
 * optimistically.
 */
export function Board({ tasks, readOnly, onMove, onOpen, onCreate }: BoardProps) {
  const serverColumns = useMemo(() => toColumns(tasks), [tasks]);
  const [dragColumns, setDragColumns] = useState<Columns | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const columns = dragColumns ?? serverColumns;
  const activeTask = activeId ? tasks.find((t) => t.id === activeId) : undefined;

  const sensors = useSensors(
    // A small distance keeps plain clicks (open the task) from starting a drag.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates }),
  );

  const labelOf = (id: string | number) => {
    const task = tasks.find((t) => t.id === id);
    return task ? `${task.key} ${task.title}` : 'task';
  };
  const placeOf = (id: string | number | undefined) => {
    if (id === undefined) return 'outside the board';
    const status = findStatus(columns, String(id));
    if (!status) return 'outside the board';
    const index = columns[status].findIndex((t) => t.id === id);
    return `${STATUS_LABELS[status]}${index >= 0 ? `, position ${index + 1} of ${columns[status].length}` : ''}`;
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${labelOf(active.id)}.`,
    onDragOver: ({ active, over }) => `${labelOf(active.id)} is over ${placeOf(over?.id)}.`,
    onDragEnd: ({ active, over }) =>
      over ? `Dropped ${labelOf(active.id)} in ${placeOf(over.id)}.` : `Drop cancelled.`,
    onDragCancel: ({ active }) => `Cancelled moving ${labelOf(active.id)}.`,
  };

  const handleDragStart = ({ active }: DragStartEvent) => {
    setActiveId(String(active.id));
    setDragColumns(serverColumns);
  };

  // Move the card into another column as soon as it hovers there.
  const handleDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !dragColumns) return;
    const from = findStatus(dragColumns, String(active.id));
    const to = findStatus(dragColumns, String(over.id));
    if (!from || !to || from === to) return;
    setDragColumns((current) => {
      if (!current) return current;
      const moving = current[from].find((t) => t.id === active.id);
      if (!moving) return current;
      const target = current[to];
      const overIndex = target.findIndex((t) => t.id === over.id);
      const index = overIndex >= 0 ? overIndex : target.length;
      return {
        ...current,
        [from]: current[from].filter((t) => t.id !== active.id),
        [to]: [...target.slice(0, index), { ...moving, status: to }, ...target.slice(index)],
      };
    });
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const working = dragColumns;
    setActiveId(null);
    setDragColumns(null);
    if (!over || !working) return;
    const taskId = String(active.id);
    const status = findStatus(working, taskId);
    if (!status) return;

    let column = working[status];
    const from = column.findIndex((t) => t.id === taskId);
    const overIndex = column.findIndex((t) => t.id === over.id);
    if (overIndex >= 0 && overIndex !== from) column = arrayMove(column, from, overIndex);

    const finalIndex = column.findIndex((t) => t.id === taskId);
    const others = column.filter((t) => t.id !== taskId);
    const afterTaskId = anchorFor(others, finalIndex);

    const original = tasks.find((t) => t.id === taskId);
    const originalColumn = serverColumns[original?.status ?? status];
    const unchanged =
      original?.status === status &&
      anchorFor(
        originalColumn.filter((t) => t.id !== taskId),
        originalColumn.findIndex((t) => t.id === taskId),
      ) === afterTaskId;
    if (!unchanged) onMove({ taskId, status, afterTaskId });
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={() => {
        setActiveId(null);
        setDragColumns(null);
      }}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            'Press Enter to open the task. To move it, press Space, then use Up and Down to change its place and Left and Right to change its column. Press Space again to drop, or Escape to cancel.',
        },
      }}
    >
      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-4 pb-4 sm:px-8">
        {TASK_STATUSES.map((status) => (
          <BoardColumn
            key={status}
            status={status}
            tasks={columns[status]}
            readOnly={readOnly}
            onOpen={onOpen}
            onCreate={onCreate}
          />
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {activeTask ? <TaskCardBody task={activeTask} dragging /> : null}
      </DragOverlay>
    </DndContext>
  );
}
