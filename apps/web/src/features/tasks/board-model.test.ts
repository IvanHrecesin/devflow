import type { TaskItem, TaskStatus } from '@devflow/shared';
import { describe, expect, it } from 'vitest';
import {
  anchorFor,
  applyMove,
  columnId,
  removeTask,
  statusFromColumnId,
  toColumns,
  upsertTask,
} from './board-model';

function task(id: string, status: TaskStatus, position: string): TaskItem {
  return {
    id,
    key: `WEB-${id}`,
    number: Number(id) || 1,
    projectId: 'p1',
    title: `Task ${id}`,
    status,
    priority: 'NONE',
    position,
    assignee: null,
    reporter: { id: 'u1', name: 'Ava', avatarUrl: null },
    dueDate: null,
    estimate: null,
    labels: [],
    commentCount: 0,
    completedAt: status === 'DONE' ? '2026-11-01T00:00:00.000Z' : null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };
}

const board = [
  task('1', 'TODO', 'a0'),
  task('2', 'TODO', 'a1'),
  task('3', 'TODO', 'a2'),
  task('4', 'DONE', 'a0'),
];
const ids = (tasks: TaskItem[]) => tasks.map((t) => t.id);

describe('toColumns', () => {
  it('groups by status in byte order of position, with every column present', () => {
    const columns = toColumns([
      task('b', 'TODO', 'a1'),
      task('a', 'TODO', 'Zz'),
      task('c', 'TODO', 'a0V'),
    ]);
    // Uppercase sorts before lowercase in byte order ('Z' < 'a').
    expect(ids(columns.TODO)).toEqual(['a', 'c', 'b']);
    expect(Object.keys(columns)).toEqual(['BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']);
    expect(columns.BACKLOG).toEqual([]);
  });
});

describe('applyMove', () => {
  it('reorders within a column, after a task or to the top', () => {
    expect(ids(toColumns(applyMove(board, '3', 'TODO', '1')).TODO)).toEqual(['1', '3', '2']);
    expect(ids(toColumns(applyMove(board, '3', 'TODO', null)).TODO)).toEqual(['3', '1', '2']);
  });

  it('moves across columns and keeps completedAt in step with DONE', () => {
    const moved = applyMove(board, '1', 'DONE', '4');
    const columns = toColumns(moved);
    expect(ids(columns.TODO)).toEqual(['2', '3']);
    expect(ids(columns.DONE)).toEqual(['4', '1']);
    expect(moved.find((t) => t.id === '1')?.completedAt).not.toBeNull();

    const reopened = applyMove(board, '4', 'TODO', '3');
    expect(reopened.find((t) => t.id === '4')?.completedAt).toBeNull();
  });

  it('leaves the board alone for an unknown task or an anchor in another column', () => {
    expect(applyMove(board, 'nope', 'TODO', null)).toEqual(board);
    expect(applyMove(board, '1', 'TODO', '4')).toEqual(board);
  });

  it('does not mutate its input', () => {
    const copy = structuredClone(board);
    applyMove(board, '1', 'DONE', null);
    expect(board).toEqual(copy);
  });
});

describe('anchors and updates', () => {
  it('turns a drop index into the task above', () => {
    const column = [task('a', 'TODO', 'a0'), task('b', 'TODO', 'a1')];
    expect(anchorFor(column, 0)).toBeNull();
    expect(anchorFor(column, 1)).toBe('a');
    expect(anchorFor(column, 2)).toBe('b');
  });

  it('upserts and removes tasks', () => {
    const changed = { ...task('2', 'DONE', 'a5') };
    expect(upsertTask(board, changed).find((t) => t.id === '2')?.status).toBe('DONE');
    expect(ids(upsertTask(board, task('9', 'BACKLOG', 'a0')))).toContain('9');
    expect(ids(removeTask(board, '2'))).toEqual(['1', '3', '4']);
  });

  it('round-trips column ids and rejects anything else', () => {
    expect(statusFromColumnId(columnId('IN_REVIEW'))).toBe('IN_REVIEW');
    expect(statusFromColumnId('column:NOPE')).toBeNull();
    expect(statusFromColumnId('some-task-id')).toBeNull();
  });
});
