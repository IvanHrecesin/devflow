import type { NotificationItem, Paginated, UnreadCountResponse } from '@devflow/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api/client';
import { queryKeys } from '../../lib/query-keys';

/** The signed-in user's notifications across all workspaces, newest first. */
export function useNotifications(unreadOnly: boolean, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.notificationList(unreadOnly),
    queryFn: ({ signal }) =>
      api<Paginated<NotificationItem>>('/api/notifications', {
        query: { limit: 30, ...(unreadOnly && { unread: true }) },
        signal,
      }),
    select: (data) => data.items,
    enabled,
  });
}

export function useUnreadCount() {
  return useQuery({
    queryKey: queryKeys.unreadCount,
    queryFn: ({ signal }) =>
      api<UnreadCountResponse>('/api/notifications/unread-count', { signal }),
    select: (data) => data.count,
    // Real-time events invalidate this; the interval is a safety net.
    refetchInterval: 120_000,
  });
}

export function useMarkRead() {
  const client = useQueryClient();
  const invalidate = () => client.invalidateQueries({ queryKey: queryKeys.notifications });
  const one = useMutation({
    mutationFn: (id: string) =>
      api<{ notification: NotificationItem }>(`/api/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: invalidate,
  });
  const all = useMutation({
    mutationFn: () => api<{ updated: number }>('/api/notifications/read-all', { method: 'POST' }),
    onSuccess: invalidate,
  });
  return { one, all };
}
