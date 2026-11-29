import type { DashboardResponse, NotificationItem, TaskDetail, TaskItem } from '@devflow/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { sessionStore } from '../../lib/api/session';
import { fakeSocket } from '../../test/fake-socket';
import { authUser, mockApi, sessionBody, workspace } from '../../test/mock-api';
import { renderApp } from '../../test/render-app';

const WS = '01936f6e-7b1a-7c00-8000-0000000000w1';
const base = `/api/workspaces/${WS}`;

const task: TaskItem = {
  id: 't1',
  key: 'WEB-1',
  number: 1,
  projectId: 'p1',
  title: 'Fix login',
  status: 'TODO',
  priority: 'HIGH',
  position: 'a0',
  assignee: null,
  reporter: { id: authUser.id, name: 'Ava Chen', avatarUrl: null },
  dueDate: '2020-01-01',
  estimate: null,
  labels: [],
  commentCount: 0,
  completedAt: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
};
const detail: TaskDetail = {
  ...task,
  description: null,
  project: { id: 'p1', key: 'WEB', name: 'Website', archived: false },
};

const dashboard = (overrides: Partial<DashboardResponse['totals']> = {}): DashboardResponse => ({
  generatedAt: '2026-11-29T10:00:00.000Z',
  today: '2026-11-29',
  projectId: null,
  totals: {
    total: 10,
    open: 7,
    done: 3,
    overdue: 2,
    dueSoon: 1,
    unassigned: 4,
    assignedToMe: 2,
    ...overrides,
  },
  byStatus: [
    { status: 'BACKLOG', count: 2 },
    { status: 'TODO', count: 3 },
    { status: 'IN_PROGRESS', count: 1 },
    { status: 'IN_REVIEW', count: 1 },
    { status: 'DONE', count: 3 },
  ],
  byPriority: [
    { priority: 'URGENT', count: 1 },
    { priority: 'HIGH', count: 2 },
    { priority: 'MEDIUM', count: 0 },
    { priority: 'LOW', count: 1 },
    { priority: 'NONE', count: 3 },
  ],
  projects: [
    {
      id: 'p1',
      key: 'WEB',
      name: 'Website',
      status: 'ACTIVE',
      targetDate: null,
      total: 10,
      done: 3,
      overdue: 2,
      progress: 0.3,
    },
  ],
  throughput: [
    { date: '2026-11-27', created: 2, completed: 0 },
    { date: '2026-11-28', created: 1, completed: 1 },
    { date: '2026-11-29', created: 0, completed: 2 },
  ],
  workload: [{ user: { id: 'u2', name: 'Priya N', avatarUrl: null }, open: 4, overdue: 1 }],
  overdueTasks: [task],
  myTasks: [],
});

const notification: NotificationItem = {
  id: 'n1',
  type: 'TASK_ASSIGNED',
  workspaceId: WS,
  actor: { id: 'u2', name: 'Priya N', avatarUrl: null },
  task: { id: 't1', key: 'WEB-1', title: 'Fix login' },
  data: {},
  readAt: null,
  createdAt: '2026-11-29T09:00:00.000Z',
};

function api(overrides: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    'POST /api/auth/refresh': { body: sessionBody() },
    'GET /api/workspaces': { body: { items: [workspace()] } },
    'GET /api/notifications/unread-count': { body: { count: 1 } },
    'GET /api/notifications': { body: { items: [notification], nextCursor: null } },
    'POST /api/notifications/n1/read': { body: { notification: { ...notification, readAt: 'x' } } },
    [`GET ${base}/dashboard`]: { body: dashboard() },
    [`GET ${base}/activity`]: { body: { items: [], nextCursor: null } },
    [`GET ${base}/projects`]: { body: { items: [], nextCursor: null } },
    [`GET ${base}/projects/p1`]: {
      body: {
        project: {
          id: 'p1',
          key: 'WEB',
          name: 'Website',
          description: null,
          status: 'ACTIVE',
          startDate: null,
          targetDate: null,
          archivedAt: null,
          createdAt: '',
          updatedAt: '',
          createdBy: { id: authUser.id, name: 'Ava', avatarUrl: null },
          memberCount: 1,
          isMember: true,
          taskCounts: { total: 1, done: 0, overdue: 1 },
        },
      },
    },
    [`GET ${base}/tasks`]: { body: { items: [task], nextCursor: null } },
    [`GET ${base}/tasks/t1`]: { body: { task: detail } },
    [`GET ${base}/tasks/t1/comments`]: { body: { items: [], nextCursor: null } },
    [`GET ${base}/tasks/t1/attachments`]: { body: { items: [] } },
    [`GET ${base}/members`]: { body: { items: [], nextCursor: null } },
    [`GET ${base}/labels`]: { body: { items: [] } },
    ...overrides,
  });
}

beforeEach(() => {
  sessionStore.set(null);
  window.localStorage.clear();
});

describe('dashboard', () => {
  it('is the workspace home and shows the real figures', async () => {
    api();
    const { router } = renderApp('/w/acme');
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/w/acme/dashboard');
    const tiles = await screen.findByText('Open tasks');
    expect(tiles.closest('div')).toHaveTextContent('7');
    expect(screen.getByRole('img', { name: 'To do: 3 tasks' })).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Website progress' })).toHaveAttribute(
      'aria-valuenow',
      '30',
    );
    expect(
      within(screen.getByRole('list', { name: 'Legend' })).getByText(/Created/),
    ).toHaveTextContent('Created (3)');
    expect(screen.getByRole('img', { name: /Created: 3, Completed: 3/ })).toBeInTheDocument();
  });

  it('offers the line chart as a table', async () => {
    api();
    renderApp('/w/acme/dashboard');
    await userEvent.click(await screen.findByRole('button', { name: 'Show table' }));
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(4); // header + 3 days
    expect(within(table).getAllByRole('row')[3]).toHaveTextContent(/02$/);
  });

  it('refetches when someone changes a task', async () => {
    const { calls } = api();
    renderApp('/w/acme/dashboard');
    await screen.findByText('Open tasks');
    const before = calls.filter((c) => c.path === `${base}/dashboard`).length;
    fakeSocket.serverEmit('task.updated', {
      workspaceId: WS,
      actorId: 'u2',
      task: { ...task, status: 'DONE' },
    });
    await waitFor(() =>
      expect(calls.filter((c) => c.path === `${base}/dashboard`).length).toBeGreaterThan(before),
    );
  });
});

describe('notifications', () => {
  it('shows the unread count and opens the task when clicked', async () => {
    const { calls } = api();
    const { router } = renderApp('/w/acme/dashboard');
    const [bell] = await screen.findAllByRole('button', { name: 'Notifications, 1 unread' });
    if (!bell) throw new Error('no bell');
    await userEvent.click(bell);
    const panel = await screen.findByRole('dialog', { name: 'Notifications' });
    await userEvent.click(
      await within(panel).findByRole('button', { name: /Priya N assigned you WEB-1/ }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/w/acme/projects/p1'));
    expect(router.state.location.search).toBe('?task=t1');
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/notifications/n1/read')).toBe(
      true,
    );
  });

  it('refreshes the count on a real-time notification', async () => {
    const { calls } = api();
    renderApp('/w/acme/dashboard');
    await screen.findAllByRole('button', { name: 'Notifications, 1 unread' });
    const before = calls.filter((c) => c.path === '/api/notifications/unread-count').length;
    fakeSocket.serverEmit('notification.created', { workspaceId: WS, notificationId: 'n2' });
    await waitFor(() =>
      expect(
        calls.filter((c) => c.path === '/api/notifications/unread-count').length,
      ).toBeGreaterThan(before),
    );
  });
});

describe('search', () => {
  it('keeps filters in the URL and sends them to the API', async () => {
    const { calls } = api();
    const { router } = renderApp('/w/acme/search');
    await screen.findByRole('link', { name: /Fix login/ });

    await userEvent.selectOptions(screen.getByLabelText('Priority'), 'HIGH');
    await userEvent.type(screen.getByLabelText('Search text'), 'login');
    await waitFor(() => expect(router.state.location.search).toContain('q=login'));
    expect(router.state.location.search).toContain('priority=HIGH');
    await waitFor(() => {
      const last = calls.filter((c) => c.path === `${base}/tasks`).at(-1);
      expect(last?.query.get('q')).toBe('login');
      expect(last?.query.get('priority')).toBe('HIGH');
    });
    expect(screen.getByRole('link', { name: /Fix login/ })).toHaveAttribute(
      'href',
      '/w/acme/tasks/t1',
    );
  });
});

describe('task panel collaboration', () => {
  it('posts a comment and shows it', async () => {
    let posted: unknown;
    const comment = {
      id: 'c1',
      taskId: 't1',
      body: 'On it!',
      author: { id: authUser.id, name: 'Ava Chen', avatarUrl: null },
      createdAt: new Date().toISOString(),
      editedAt: null,
    };
    let comments: unknown[] = [];
    api({
      [`GET ${base}/tasks/t1/comments`]: () => ({ body: { items: comments, nextCursor: null } }),
      [`POST ${base}/tasks/t1/comments`]: (req) => {
        posted = req.body;
        comments = [comment];
        return { status: 201, body: { comment } };
      },
    });
    renderApp('/w/acme/projects/p1?task=t1');
    const panel = await screen.findByRole('dialog', { name: 'WEB-1: Fix login' });
    await userEvent.type(await within(panel).findByLabelText('Write a comment'), 'On it!');
    await userEvent.click(within(panel).getByRole('button', { name: 'Comment' }));
    expect(await within(panel).findByText('On it!')).toBeInTheDocument();
    expect(posted).toEqual({ body: 'On it!' });
  });
});
