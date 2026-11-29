import type { TaskItem } from '@devflow/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { sessionFromResponse, sessionStore } from '../../lib/api/session';
import { queryKeys } from '../../lib/query-keys';
import { errorBody, mockApi, sessionBody } from '../../test/mock-api';
import { toColumns } from './board-model';
import { useMoveTask } from './tasks-api';

const WS = 'w1';
const PROJECT = 'p1';

const base = (id: string, status: TaskItem['status'], position: string): TaskItem => ({
  id,
  key: `WEB-${id}`,
  number: 1,
  projectId: PROJECT,
  title: id,
  status,
  priority: 'NONE',
  position,
  assignee: null,
  reporter: { id: 'u1', name: 'Ava', avatarUrl: null },
  dueDate: null,
  estimate: null,
  labels: [],
  commentCount: 0,
  completedAt: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
});

const initial = [base('a', 'TODO', 'a0'), base('b', 'TODO', 'a1')];

function setup() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  client.setQueryData(queryKeys.board(WS, PROJECT), initial);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useMoveTask(WS, PROJECT), { wrapper });
  const board = () => client.getQueryData<TaskItem[]>(queryKeys.board(WS, PROJECT)) ?? [];
  return { result, board };
}

beforeEach(() => {
  sessionStore.set(sessionFromResponse(sessionBody()));
});

describe('useMoveTask', () => {
  it('updates the board before the server answers, then applies the server result', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    mockApi({
      'POST /api/workspaces/w1/tasks/a/move': () => ({
        body: { task: { ...base('a', 'DONE', 'a0'), project: {} } },
      }),
      'GET /api/workspaces/w1/projects': { body: { items: [], nextCursor: null } },
    });
    const { result, board } = setup();

    // Hold the response until we've looked at the optimistic state.
    const original = globalThis.fetch;
    globalThis.fetch = async (...args) => {
      await gate;
      return original(...args);
    };

    act(() => result.current.mutate({ taskId: 'a', status: 'DONE', afterTaskId: null }));
    await waitFor(() => expect(toColumns(board()).DONE.map((t) => t.id)).toEqual(['a']));
    expect(toColumns(board()).TODO.map((t) => t.id)).toEqual(['b']);

    release();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(board().find((t) => t.id === 'a')?.position).toBe('a0'); // the server's key
  });

  it('restores the board when the server refuses the move', async () => {
    mockApi({
      'POST /api/workspaces/w1/tasks/a/move': {
        status: 409,
        body: errorBody('CONFLICT', 'This project is archived. Unarchive it to make changes.'),
      },
      'GET /api/workspaces/w1/tasks': { body: { items: initial, nextCursor: null } },
    });
    const { result, board } = setup();

    act(() => result.current.mutate({ taskId: 'a', status: 'DONE', afterTaskId: null }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(board()).toEqual(initial);
    expect(result.current.error?.message).toMatch(/archived/);
  });
});
