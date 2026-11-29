import type {
  CreateProjectInput,
  Paginated,
  ProjectItem,
  ProjectMemberItem,
  ProjectResponse,
  UpdateProjectInput,
} from '@devflow/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api/client';
import { queryKeys } from '../../lib/query-keys';

const base = (workspaceId: string) => `/api/workspaces/${workspaceId}/projects`;

export type ArchivedFilter = 'false' | 'true';

export function useProjects(workspaceId: string, archived: ArchivedFilter) {
  return useInfiniteQuery({
    queryKey: queryKeys.projectList(workspaceId, archived),
    queryFn: ({ pageParam, signal }) =>
      api<Paginated<ProjectItem>>(base(workspaceId), {
        query: { archived, cursor: pageParam, limit: 50 },
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useProject(workspaceId: string, projectId: string) {
  return useQuery({
    queryKey: queryKeys.project(workspaceId, projectId),
    queryFn: ({ signal }) => api<ProjectResponse>(`${base(workspaceId)}/${projectId}`, { signal }),
    select: (data) => data.project,
  });
}

export function useCreateProject(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProjectInput) =>
      api<ProjectResponse>(base(workspaceId), { method: 'POST', body: input }),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.projects(workspaceId) }),
  });
}

export function useUpdateProject(workspaceId: string, projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProjectInput) =>
      api<ProjectResponse>(`${base(workspaceId)}/${projectId}`, { method: 'PATCH', body: input }),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.projects(workspaceId) }),
  });
}

export function useSetArchived(workspaceId: string, projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (archived: boolean) =>
      api<ProjectResponse>(
        `${base(workspaceId)}/${projectId}/${archived ? 'archive' : 'unarchive'}`,
        { method: 'POST' },
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.projects(workspaceId) }),
  });
}

export function useProjectMembers(workspaceId: string, projectId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.projectMembers(workspaceId, projectId),
    queryFn: ({ signal }) =>
      api<Paginated<ProjectMemberItem>>(`${base(workspaceId)}/${projectId}/members`, {
        query: { limit: 100 },
        signal,
      }),
    select: (data) => data.items,
    enabled,
  });
}

export function useProjectTeam(workspaceId: string, projectId: string) {
  const client = useQueryClient();
  const invalidate = () => client.invalidateQueries({ queryKey: queryKeys.projects(workspaceId) });
  const add = useMutation({
    mutationFn: (userId: string) =>
      api<void>(`${base(workspaceId)}/${projectId}/members`, {
        method: 'POST',
        body: { userId },
      }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (userId: string) =>
      api<void>(`${base(workspaceId)}/${projectId}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
  return { add, remove };
}
