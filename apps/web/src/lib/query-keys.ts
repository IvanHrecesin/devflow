/**
 * Every React Query key in one place, so invalidation stays consistent.
 * Everything inside a workspace starts with ['workspace', id], so a single
 * prefix invalidates all of it.
 */
export const queryKeys = {
  workspaces: ['workspaces'] as const,
  workspace: (workspaceId: string) => ['workspace', workspaceId] as const,
  members: (workspaceId: string) => ['workspace', workspaceId, 'members'] as const,
  allMembers: (workspaceId: string) => ['workspace', workspaceId, 'members', 'all'] as const,
  invitations: (workspaceId: string) => ['workspace', workspaceId, 'invitations'] as const,
  invitationPreview: (token: string) => ['invitation-preview', token] as const,

  projects: (workspaceId: string) => ['workspace', workspaceId, 'projects'] as const,
  projectList: (workspaceId: string, archived: string) =>
    ['workspace', workspaceId, 'projects', 'list', archived] as const,
  project: (workspaceId: string, projectId: string) =>
    ['workspace', workspaceId, 'projects', 'detail', projectId] as const,
  projectMembers: (workspaceId: string, projectId: string) =>
    ['workspace', workspaceId, 'projects', 'detail', projectId, 'members'] as const,

  /** All tasks of one project in board order. */
  board: (workspaceId: string, projectId: string) =>
    ['workspace', workspaceId, 'board', projectId] as const,
  boards: (workspaceId: string) => ['workspace', workspaceId, 'board'] as const,
  task: (workspaceId: string, taskId: string) =>
    ['workspace', workspaceId, 'task', taskId] as const,
  labels: (workspaceId: string) => ['workspace', workspaceId, 'labels'] as const,
  comments: (workspaceId: string, taskId: string) =>
    ['workspace', workspaceId, 'task', taskId, 'comments'] as const,
  taskActivity: (workspaceId: string, taskId: string) =>
    ['workspace', workspaceId, 'task', taskId, 'activity'] as const,
  attachments: (workspaceId: string, taskId: string) =>
    ['workspace', workspaceId, 'task', taskId, 'attachments'] as const,
  search: (workspaceId: string, params: Record<string, string>) =>
    ['workspace', workspaceId, 'search', params] as const,
  dashboards: (workspaceId: string) => ['workspace', workspaceId, 'dashboard'] as const,
  dashboard: (workspaceId: string, projectId: string, days: number) =>
    ['workspace', workspaceId, 'dashboard', projectId, days] as const,

  /** Notifications span workspaces, so they live outside the workspace prefix. */
  notifications: ['notifications'] as const,
  notificationList: (unreadOnly: boolean) => ['notifications', 'list', unreadOnly] as const,
  unreadCount: ['notifications', 'unread-count'] as const,
};
