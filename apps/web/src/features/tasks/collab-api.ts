import type {
  ActivityItem,
  AttachmentItem,
  AttachmentResponse,
  CommentItem,
  CommentResponse,
  Paginated,
  TaskItem,
} from '@devflow/shared';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api, apiBlob } from '../../lib/api/client';
import { queryKeys } from '../../lib/query-keys';

const ws = (workspaceId: string) => `/api/workspaces/${workspaceId}`;

/** Keeps the comment count on board cards in step without refetching the board. */
export function bumpCommentCount(
  client: QueryClient,
  workspaceId: string,
  taskId: string,
  delta: number,
) {
  for (const [key, tasks] of client.getQueriesData<TaskItem[]>({
    queryKey: queryKeys.boards(workspaceId),
  })) {
    if (!tasks?.some((t) => t.id === taskId)) continue;
    client.setQueryData<TaskItem[]>(key, (old) =>
      old?.map((t) =>
        t.id === taskId ? { ...t, commentCount: Math.max(0, t.commentCount + delta) } : t,
      ),
    );
  }
}

// ─── Comments ───────────────────────────────────────────────────────────────

export function useComments(workspaceId: string, taskId: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.comments(workspaceId, taskId),
    queryFn: ({ pageParam, signal }) =>
      api<Paginated<CommentItem>>(`${ws(workspaceId)}/tasks/${taskId}/comments`, {
        query: { cursor: pageParam, limit: 50 },
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useCommentMutations(workspaceId: string, taskId: string) {
  const client = useQueryClient();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: queryKeys.comments(workspaceId, taskId) });
    void client.invalidateQueries({ queryKey: queryKeys.taskActivity(workspaceId, taskId) });
  };
  const url = `${ws(workspaceId)}/tasks/${taskId}/comments`;

  const add = useMutation({
    mutationFn: (body: string) => api<CommentResponse>(url, { method: 'POST', body: { body } }),
    onSuccess: () => {
      bumpCommentCount(client, workspaceId, taskId, 1);
      refresh();
    },
  });
  const edit = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      api<CommentResponse>(`${url}/${id}`, { method: 'PATCH', body: { body } }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api<void>(`${url}/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      bumpCommentCount(client, workspaceId, taskId, -1);
      refresh();
    },
  });
  return { add, edit, remove };
}

// ─── Task history ───────────────────────────────────────────────────────────

export function useTaskActivity(workspaceId: string, taskId: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.taskActivity(workspaceId, taskId),
    queryFn: ({ pageParam, signal }) =>
      api<Paginated<ActivityItem>>(`${ws(workspaceId)}/activity`, {
        query: { taskId, cursor: pageParam, limit: 20 },
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

// ─── Attachments ────────────────────────────────────────────────────────────

export function useAttachments(workspaceId: string, taskId: string) {
  return useQuery({
    queryKey: queryKeys.attachments(workspaceId, taskId),
    queryFn: ({ signal }) =>
      api<{ items: AttachmentItem[] }>(`${ws(workspaceId)}/tasks/${taskId}/attachments`, {
        signal,
      }),
    select: (data) => data.items,
  });
}

export function useAttachmentMutations(workspaceId: string, taskId: string) {
  const client = useQueryClient();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: queryKeys.attachments(workspaceId, taskId) });
    void client.invalidateQueries({ queryKey: queryKeys.taskActivity(workspaceId, taskId) });
  };
  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return api<AttachmentResponse>(`${ws(workspaceId)}/tasks/${taskId}/attachments`, {
        method: 'POST',
        form,
      });
    },
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      api<void>(`${ws(workspaceId)}/attachments/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  return { upload, remove };
}

/** Fetches with the bearer token and hands the file to the browser. */
export async function downloadAttachment(workspaceId: string, attachment: AttachmentItem) {
  const { blob } = await apiBlob(`${ws(workspaceId)}/attachments/${attachment.id}/content`);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = attachment.fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
