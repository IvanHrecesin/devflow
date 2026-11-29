import type { ProjectItem, TaskDetail, TaskItem } from '@devflow/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { sessionStore } from '../../lib/api/session';
import { fakeSocket } from '../../test/fake-socket';
import { authUser, mockApi, sessionBody, workspace, type MockRequest } from '../../test/mock-api';
import { renderApp } from '../../test/render-app';

const WS = '01936f6e-7b1a-7c00-8000-0000000000w1';
const P = 'p-web';
const base = `/api/workspaces/${WS}`;

const project = (overrides: Partial<ProjectItem> = {}): ProjectItem => ({
  id: P,
  key: 'WEB',
  name: 'Website',
  description: 'Marketing site',
  status: 'ACTIVE',
  startDate: null,
  targetDate: null,
  archivedAt: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  createdBy: { id: authUser.id, name: 'Ava Chen', avatarUrl: null },
  memberCount: 2,
  isMember: true,
  taskCounts: { total: 3, done: 1, overdue: 1 },
  ...overrides,
});

const task = (
  n: number,
  status: TaskItem['status'],
  position: string,
  extra: Partial<TaskItem> = {},
): TaskItem => ({
  id: `t${n}`,
  key: `WEB-${n}`,
  number: n,
  projectId: P,
  title: `Task number ${n}`,
  status,
  priority: 'NONE',
  position,
  assignee: null,
  reporter: { id: authUser.id, name: 'Ava Chen', avatarUrl: null },
  dueDate: null,
  estimate: null,
  labels: [],
  commentCount: 0,
  completedAt: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  ...extra,
});

const detail = (t: TaskItem, archived = false): TaskDetail => ({
  ...t,
  description: null,
  project: { id: P, key: 'WEB', name: 'Website', archived },
});

const tasks = [
  task(1, 'TODO', 'a0', { title: 'Fix login', priority: 'URGENT', dueDate: '2020-01-01' }),
  task(2, 'TODO', 'a1', { title: 'Write docs' }),
  task(3, 'DONE', 'a0', { title: 'Ship pricing' }),
];

function api(overrides: Record<string, Parameters<typeof mockApi>[0][string]> = {}) {
  return mockApi({
    'POST /api/auth/refresh': { body: sessionBody() },
    'GET /api/workspaces': { body: { items: [workspace()] } },
    [`GET ${base}/projects`]: { body: { items: [project()], nextCursor: null } },
    [`GET ${base}/projects/${P}`]: { body: { project: project() } },
    [`GET ${base}/tasks`]: { body: { items: tasks, nextCursor: null } },
    [`GET ${base}/members`]: { body: { items: [], nextCursor: null } },
    [`GET ${base}/labels`]: { body: { items: [] } },
    ...overrides,
  });
}

const column = (name: string) => screen.getByRole('region', { name: new RegExp(`^${name}`) });
const cardTitles = (name: string) =>
  within(column(name))
    .queryAllByRole('button', { name: /^WEB-\d+:/ })
    .map((b) => b.getAttribute('aria-label'));

beforeEach(() => {
  sessionStore.set(null);
  window.localStorage.clear();
});

describe('projects page', () => {
  it('lists projects with real progress and links to their board', async () => {
    api();
    renderApp(`/w/acme/projects`);
    const link = await screen.findByRole('link', { name: /Website/ });
    expect(link).toHaveAttribute('href', `/w/acme/projects/${P}`);
    expect(within(link).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '33');
    expect(within(link).getByText('1 overdue')).toBeInTheDocument();
  });

  it('is reachable from the sidebar', async () => {
    api();
    renderApp('/w/acme/projects');
    const nav = (await screen.findAllByRole('navigation', { name: 'Workspace' }))[0];
    if (!nav) throw new Error('no sidebar');
    expect(within(nav).getByRole('link', { name: 'Projects' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});

describe('board', () => {
  it('shows every status column with its tasks in board order', async () => {
    api();
    renderApp(`/w/acme/projects/${P}`);
    await screen.findByText('Fix login');
    expect(cardTitles('To do')).toEqual(['WEB-1: Fix login', 'WEB-2: Write docs']);
    expect(cardTitles('Done')).toEqual(['WEB-3: Ship pricing']);
    expect(within(column('Backlog')).getByText('Drop tasks here')).toBeInTheDocument();
    expect(within(column('To do')).getByText(/Overdue, due/)).toBeInTheDocument();
  });

  it('adds a task from a column', async () => {
    const created = task(4, 'IN_PROGRESS', 'a0', { title: 'New thing' });
    const { calls } = api({
      [`POST ${base}/tasks`]: { status: 201, body: { task: detail(created) } },
    });
    renderApp(`/w/acme/projects/${P}`);
    await screen.findByText('Fix login');
    await userEvent.click(within(column('In progress')).getByRole('button', { name: /Add task/ }));
    await userEvent.type(
      screen.getByLabelText('New task title in In progress'),
      'New thing{Enter}',
    );
    await waitFor(() => expect(cardTitles('In progress')).toEqual(['WEB-4: New thing']));
    expect(calls.find((c) => c.method === 'POST' && c.path === `${base}/tasks`)?.body).toEqual({
      projectId: P,
      title: 'New thing',
      status: 'IN_PROGRESS',
    });
  });

  it('filters cards by text', async () => {
    api();
    renderApp(`/w/acme/projects/${P}`);
    await screen.findByText('Fix login');
    await userEvent.type(screen.getByLabelText('Filter by title or key'), 'docs');
    expect(cardTitles('To do')).toEqual(['WEB-2: Write docs']);
    expect(screen.getByText('Showing 1 of 3')).toBeInTheDocument();
  });

  it('opens a task in the side panel and saves a field change', async () => {
    const t1 = tasks[0];
    if (!t1) throw new Error('fixture');
    let patched: MockRequest | undefined;
    api({
      [`GET ${base}/tasks/t1`]: { body: { task: detail(t1) } },
      [`PATCH ${base}/tasks/t1`]: (req) => {
        patched = req;
        return { body: { task: detail({ ...t1, priority: 'LOW' }) } };
      },
    });
    const { router } = renderApp(`/w/acme/projects/${P}`);
    await userEvent.click(await screen.findByRole('button', { name: 'WEB-1: Fix login' }));
    expect(router.state.location.search).toBe('?task=t1');

    const panel = await screen.findByRole('dialog', { name: 'WEB-1: Fix login' });
    await userEvent.selectOptions(within(panel).getByLabelText('Priority'), 'LOW');
    await waitFor(() => expect(patched?.body).toEqual({ priority: 'LOW' }));
    // The card on the board reflects the saved value.
    await waitFor(() =>
      expect(within(column('To do')).getAllByRole('img', { name: 'Low' }).length).toBeGreaterThan(
        0,
      ),
    );
  });

  it('is read-only for an archived project', async () => {
    const t1 = tasks[0];
    if (!t1) throw new Error('fixture');
    api({
      [`GET ${base}/projects/${P}`]: {
        body: { project: project({ archivedAt: '2026-11-20T00:00:00.000Z' }) },
      },
      [`GET ${base}/tasks/t1`]: { body: { task: detail(t1, true) } },
    });
    renderApp(`/w/acme/projects/${P}?task=t1`);
    const panel = await screen.findByRole('dialog', { name: 'WEB-1: Fix login' });
    expect(within(panel).getByText(/archived, so its tasks are read-only/)).toBeInTheDocument();
    expect(within(panel).getByLabelText('Priority')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Add task/ })).toBeNull();
  });
});

describe('real-time updates', () => {
  it('subscribes to the workspace and applies other people’s changes', async () => {
    api();
    renderApp(`/w/acme/projects/${P}`);
    await screen.findByText('Fix login');
    expect(fakeSocket.sent).toContainEqual({
      event: 'workspace:subscribe',
      payload: { workspaceId: WS },
    });

    const moved = tasks[1];
    if (!moved) throw new Error('fixture');
    fakeSocket.serverEmit('task.updated', {
      workspaceId: WS,
      actorId: 'someone-else',
      task: { ...moved, status: 'IN_REVIEW', position: 'a0' },
    });
    await waitFor(() => expect(cardTitles('In review')).toEqual(['WEB-2: Write docs']));

    fakeSocket.serverEmit('task.deleted', {
      workspaceId: WS,
      actorId: 'someone-else',
      taskId: 't1',
      projectId: P,
    });
    await waitFor(() => expect(cardTitles('To do')).toEqual([]));
  });

  it('leaves the workspace when access is revoked', async () => {
    api();
    const { router } = renderApp(`/w/acme/projects/${P}`);
    await screen.findByText('Fix login');
    fakeSocket.serverEmit('workspace.access-revoked', { workspaceId: WS });
    await waitFor(() => expect(router.state.location.pathname).not.toContain('/projects'));
  });
});
