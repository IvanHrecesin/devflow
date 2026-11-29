import type { Paginated, TaskItem } from '@devflow/shared';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { api } from '../../lib/api/client';
import { queryKeys } from '../../lib/query-keys';

/** Search parameters exactly as they appear in the page URL (and the API query). */
export type SearchParams = Record<string, string>;

export function useTaskSearch(workspaceId: string, params: SearchParams) {
  return useInfiniteQuery({
    queryKey: queryKeys.search(workspaceId, params),
    queryFn: ({ pageParam, signal }) =>
      api<Paginated<TaskItem>>(`/api/workspaces/${workspaceId}/tasks`, {
        query: { ...params, cursor: pageParam, limit: 50 },
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}
