import type {
  AcceptInvitationResponse,
  CreateWorkspaceInput,
  InvitationItem,
  InvitationPreviewResponse,
  InvitationResponse,
  InviteMemberInput,
  MemberResponse,
  Paginated,
  Role,
  UpdateWorkspaceInput,
  WorkspaceListResponse,
  WorkspaceMemberItem,
  WorkspaceResponse,
} from '@devflow/shared';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api } from '../../lib/api/client';
import { queryKeys } from '../../lib/query-keys';

const base = (workspaceId: string) => `/api/workspaces/${workspaceId}`;

/** Everything cached about one workspace plus the list it appears in. */
function invalidateWorkspace(client: QueryClient, workspaceId: string) {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.workspaces }),
    client.invalidateQueries({ queryKey: queryKeys.workspace(workspaceId) }),
  ]);
}

export function useWorkspaces() {
  return useQuery({
    queryKey: queryKeys.workspaces,
    queryFn: ({ signal }) => api<WorkspaceListResponse>('/api/workspaces', { signal }),
    select: (data) => data.items,
  });
}

export function useWorkspaceDetail(workspaceId: string) {
  return useQuery({
    queryKey: queryKeys.workspace(workspaceId),
    queryFn: ({ signal }) => api<WorkspaceResponse>(base(workspaceId), { signal }),
    select: (data) => data.workspace,
  });
}

export function useCreateWorkspace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateWorkspaceInput) =>
      api<WorkspaceResponse>('/api/workspaces', { method: 'POST', body: input }),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.workspaces }),
  });
}

export function useUpdateWorkspace(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateWorkspaceInput) =>
      api<WorkspaceResponse>(base(workspaceId), { method: 'PATCH', body: input }),
    onSuccess: () => invalidateWorkspace(client, workspaceId),
  });
}

export function useDeleteWorkspace(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>(base(workspaceId), { method: 'DELETE' }),
    onSuccess: () => {
      client.removeQueries({ queryKey: queryKeys.workspace(workspaceId) });
      return client.invalidateQueries({ queryKey: queryKeys.workspaces });
    },
  });
}

// ─── Members ────────────────────────────────────────────────────────────────

export function useMembers(workspaceId: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.members(workspaceId),
    queryFn: ({ pageParam, signal }) =>
      api<Paginated<WorkspaceMemberItem>>(`${base(workspaceId)}/members`, {
        query: { cursor: pageParam, limit: 50 },
        signal,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useChangeRole(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: Role }) =>
      api<MemberResponse>(`${base(workspaceId)}/members/${userId}`, {
        method: 'PATCH',
        body: { role },
      }),
    // Your own role may have changed: refresh the workspace list too.
    onSuccess: () => invalidateWorkspace(client, workspaceId),
  });
}

export function useRemoveMember(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) =>
      api<void>(`${base(workspaceId)}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: () => invalidateWorkspace(client, workspaceId),
  });
}

// ─── Invitations ────────────────────────────────────────────────────────────

export function useInvitations(workspaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.invitations(workspaceId),
    queryFn: ({ signal }) =>
      api<Paginated<InvitationItem>>(`${base(workspaceId)}/invitations`, {
        query: { limit: 100 },
        signal,
      }),
    select: (data) => data.items,
    enabled,
  });
}

export function useInvite(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: InviteMemberInput) =>
      api<InvitationResponse>(`${base(workspaceId)}/invitations`, { method: 'POST', body: input }),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.invitations(workspaceId) }),
  });
}

export function useRevokeInvitation(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) =>
      api<void>(`${base(workspaceId)}/invitations/${invitationId}`, { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.invitations(workspaceId) }),
  });
}

export function useInvitationPreview(token: string) {
  return useQuery({
    queryKey: queryKeys.invitationPreview(token),
    queryFn: ({ signal }) =>
      api<InvitationPreviewResponse>('/api/invitations/preview', {
        method: 'POST',
        body: { token },
        auth: false,
        signal,
      }),
    select: (data) => data.invitation,
    enabled: token.length > 0,
    staleTime: Infinity,
  });
}

export function useAcceptInvitation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (token: string) =>
      api<AcceptInvitationResponse>('/api/invitations/accept', { method: 'POST', body: { token } }),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.workspaces }),
  });
}
