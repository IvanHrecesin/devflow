import type { DashboardResponse } from '@devflow/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api/client';
import { queryKeys } from '../../lib/query-keys';

export function useDashboard(workspaceId: string, projectId: string, days: number) {
  return useQuery({
    queryKey: queryKeys.dashboard(workspaceId, projectId, days),
    queryFn: ({ signal }) =>
      api<DashboardResponse>(`/api/workspaces/${workspaceId}/dashboard`, {
        query: { projectId: projectId || undefined, days },
        signal,
      }),
    // Keep the old figures on screen while a filter change loads.
    placeholderData: keepPreviousData,
  });
}
