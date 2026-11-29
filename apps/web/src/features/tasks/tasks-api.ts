import type {
  CreateTaskInput,
  LabelItem,
  LabelResponse,
  Paginated,
  TaskItem,
  TaskResponse,
  TaskStatus,
  UpdateTaskInput,
  WorkspaceMemberItem,
} from '@devflow/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api/client';
import { queryKeys } from '../../lib/query-keys';
import { applyMove, removeTask, upsertTask } from './board-model';

const tasksUrl = (workspaceId: string) => `/api/workspaces/${workspaceId}/tasks`;

/** Boards beyond this are paged further by the API; the UI shows a notice. */
const MAX_BOARD_PAGES = 20;

/** Every task of a project, in board order (archived projects included, read-only). */
export function useBoard(workspaceId: string, projectId: string) {
  return useQuery({
    queryKey: queryKeys.board(workspaceId, projectId),
    queryFn: async ({ signal }) => {
      const tasks: TaskItem[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_BOARD_PAGES; page++) {
        const result = await api<Paginated<TaskItem>>(tasksUrl(workspaceId), {
          query: { projectId, sort: 'position', limit: 100, includeArchived: true, cursor },
          signal,
        });
        tasks.push(...result.items);
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }
      return tasks;
    },
  });
}

export function useTask(workspaceId: string, taskId: string | null) {
  return useQuery({
    queryKey: queryKeys.task(workspaceId, taskId ?? ''),
    queryFn: ({ signal }) =>
      api<TaskResponse>(`${tasksUrl(workspaceId)}/${taskId ?? ''}`, { signal }),
    select: (data) => data.task,
    enabled: taskId !== null,
  });
}

/** Board caches and project counts after a task changed. */
export function syncTask(client: QueryClient, workspaceId: string, task: TaskItem) {
  client.setQueryData<TaskItem[]>(queryKeys.board(workspaceId, task.projectId), (old) =>
    old ? upsertTask(old, task) : old,
  );
  void client.invalidateQueries({ queryKey: queryKeys.projects(workspaceId) });
}

export function dropTask(
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  taskId: string,
) {
  client.setQueryData<TaskItem[]>(queryKeys.board(workspaceId, projectId), (old) =>
    old ? removeTask(old, taskId) : old,
  );
  client.removeQueries({ queryKey: queryKeys.task(workspaceId, taskId) });
  void client.invalidateQueries({ queryKey: queryKeys.projects(workspaceId) });
}

export const moveMutationKey = (workspaceId: string) => ['move-task', workspaceId] as const;

export interface MoveVariables {
  taskId: string;
  status: TaskStatus;
  /** The task directly above the drop position, or null for the top. */
  afterTaskId: string | null;
}

/**
 * Drag-and-drop moves are optimistic: the board updates at once and is
 * restored from a snapshot if the server refuses (e.g. the project was
 * archived, or someone else changed the column). Then it refetches.
 */
export function useMoveTask(workspaceId: string, projectId: string) {
  const client = useQueryClient();
  const key = queryKeys.board(workspaceId, projectId);
  return useMutation({
    mutationKey: moveMutationKey(workspaceId),
    mutationFn: ({ taskId, status, afterTaskId }: MoveVariables) =>
      api<TaskResponse>(`${tasksUrl(workspaceId)}/${taskId}/move`, {
        method: 'POST',
        body: { status, afterTaskId },
      }),
    onMutate: async ({ taskId, status, afterTaskId }) => {
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<TaskItem[]>(key);
      if (previous) client.setQueryData(key, applyMove(previous, taskId, status, afterTaskId));
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) client.setQueryData(key, context.previous);
      void client.invalidateQueries({ queryKey: key });
    },
    onSuccess: ({ task }) => {
      syncTask(client, workspaceId, task);
      client.setQueryData(queryKeys.task(workspaceId, task.id), { task });
    },
  });
}

export function useCreateTask(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTaskInput) =>
      api<TaskResponse>(tasksUrl(workspaceId), { method: 'POST', body: input }),
    onSuccess: ({ task }) => syncTask(client, workspaceId, task),
  });
}

export function useUpdateTask(workspaceId: string, taskId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateTaskInput) =>
      api<TaskResponse>(`${tasksUrl(workspaceId)}/${taskId}`, { method: 'PATCH', body: input }),
    onSuccess: (response) => {
      client.setQueryData(queryKeys.task(workspaceId, taskId), response);
      syncTask(client, workspaceId, response.task);
    },
  });
}

export function useDeleteTask(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (task: { id: string; projectId: string }) =>
      api<void>(`${tasksUrl(workspaceId)}/${task.id}`, { method: 'DELETE' }),
    onSuccess: (_data, task) => dropTask(client, workspaceId, task.projectId, task.id),
  });
}

// ─── Lookups used by the task editor ────────────────────────────────────────

export function useLabels(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.labels(workspaceId),
    queryFn: ({ signal }) =>
      api<{ items: LabelItem[] }>(`/api/workspaces/${workspaceId}/labels`, { signal }),
    select: (data) => data.items,
  });
}

export function useCreateLabel(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; color: string }) =>
      api<LabelResponse>(`/api/workspaces/${workspaceId}/labels`, { method: 'POST', body: input }),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.labels(workspaceId) }),
  });
}

/** Everyone in the workspace (for assignee pickers). */
export function useAllMembers(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.allMembers(workspaceId),
    queryFn: async ({ signal }) => {
      const members: WorkspaceMemberItem[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 20; page++) {
        const result = await api<Paginated<WorkspaceMemberItem>>(
          `/api/workspaces/${workspaceId}/members`,
          { query: { limit: 100, cursor }, signal },
        );
        members.push(...result.items);
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }
      return members.sort((a, b) => a.name.localeCompare(b.name));
    },
    staleTime: 5 * 60_000,
  });
}
