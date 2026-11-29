import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { sessionStore } from '../lib/api/session';
import { local, STORAGE_KEYS } from '../lib/storage';
import { authUser, errorBody, mockApi, sessionBody, workspace } from '../test/mock-api';
import { renderApp } from '../test/render-app';

const signedOut = { status: 401, body: errorBody('UNAUTHORIZED', 'Session expired') };

const member = (id: string, name: string, role: string, email = `${id}@devflow.dev`) => ({
  id: `m-${id}`,
  userId: id,
  name,
  email,
  avatarUrl: null,
  role,
  joinedAt: '2026-01-01T00:00:00.000Z',
});

const acmeMembers = {
  items: [
    member(authUser.id, 'Ava Chen', 'OWNER', authUser.email),
    member('u-marcus', 'Marcus Reid', 'ADMIN'),
    member('u-priya', 'Priya Natarajan', 'MEMBER'),
  ],
  nextCursor: null,
};

beforeEach(() => {
  sessionStore.set(null);
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.documentElement.classList.remove('dark');
});

describe('signed-out visitors', () => {
  it('are sent to sign in, keeping where they wanted to go', async () => {
    mockApi({ 'POST /api/auth/refresh': signedOut });
    const { router } = renderApp('/w/acme/members');
    expect(await screen.findByRole('heading', { name: 'Sign in to DevFlow' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.search).toBe(`?next=${encodeURIComponent('/w/acme/members')}`);
  });

  it('see field errors before anything is sent', async () => {
    const { calls } = mockApi({ 'POST /api/auth/refresh': signedOut });
    renderApp('/login');
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(
      'Enter a valid email address.',
    );
    expect(calls.map((c) => c.path)).toEqual(['/api/auth/refresh']);
  });

  it('see the server message for wrong credentials', async () => {
    mockApi({
      'POST /api/auth/refresh': signedOut,
      'POST /api/auth/login': {
        status: 401,
        body: errorBody('UNAUTHORIZED', 'Invalid email or password.'),
      },
    });
    renderApp('/login');
    await userEvent.type(await screen.findByLabelText('Email'), 'ava@devflow.dev');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.');
  });

  it('land back where they were going after signing in', async () => {
    mockApi({
      'POST /api/auth/refresh': signedOut,
      'POST /api/auth/login': { body: sessionBody() },
      'GET /api/workspaces': { body: { items: [workspace()] } },
      'GET /api/workspaces/01936f6e-7b1a-7c00-8000-0000000000w1/members': { body: acmeMembers },
      'GET /api/workspaces/01936f6e-7b1a-7c00-8000-0000000000w1/invitations': {
        body: { items: [], nextCursor: null },
      },
    });
    const { router } = renderApp('/w/acme/members');
    await userEvent.type(await screen.findByLabelText('Email'), 'Ava@devflow.dev');
    await userEvent.type(screen.getByLabelText('Password'), 'devflow-demo');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Members' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/w/acme/members');
  });

  it('see server validation errors on the matching registration field', async () => {
    mockApi({
      'POST /api/auth/refresh': signedOut,
      'POST /api/auth/register': {
        status: 409,
        body: errorBody('CONFLICT', 'An account with this email already exists.'),
      },
    });
    renderApp('/register');
    await userEvent.type(await screen.findByLabelText('Full name'), 'Ava');
    await userEvent.type(screen.getByLabelText('Email'), 'ava@devflow.dev');
    await userEvent.type(screen.getByLabelText('Password'), 'long enough');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists');
  });
});

describe('signed-in users', () => {
  it('are restored from the refresh cookie and taken to their last workspace', async () => {
    local.set(STORAGE_KEYS.lastWorkspace, 'northwind');
    mockApi({
      'POST /api/auth/refresh': { body: sessionBody() },
      'GET /api/workspaces': {
        body: {
          items: [
            workspace(),
            workspace({ id: 'w2', name: 'Northwind Labs', slug: 'northwind', role: 'MEMBER' }),
          ],
        },
      },
      'GET /api/workspaces/w2/projects': { body: { items: [], nextCursor: null } },
      'GET /api/workspaces/w2/dashboard': { status: 503, body: undefined },
    });
    const { router } = renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/w/northwind/dashboard');
  });

  it('without workspaces are asked to create one', async () => {
    mockApi({
      'POST /api/auth/refresh': { body: sessionBody() },
      'GET /api/workspaces': { body: { items: [] } },
    });
    renderApp('/');
    expect(
      await screen.findByRole('heading', { name: 'Create your first workspace' }),
    ).toBeInTheDocument();
  });

  it('see a clear page for a workspace they do not belong to', async () => {
    mockApi({
      'POST /api/auth/refresh': { body: sessionBody() },
      'GET /api/workspaces': { body: { items: [workspace()] } },
    });
    renderApp('/w/someone-elses/members');
    expect(await screen.findByRole('heading', { name: 'Workspace not found' })).toBeInTheDocument();
  });
});

describe('members page', () => {
  it('gives owners role controls and invitations', async () => {
    mockApi({
      'POST /api/auth/refresh': { body: sessionBody() },
      'GET /api/workspaces': { body: { items: [workspace({ role: 'OWNER' })] } },
      'GET /api/workspaces/01936f6e-7b1a-7c00-8000-0000000000w1/members': { body: acmeMembers },
      'GET /api/workspaces/01936f6e-7b1a-7c00-8000-0000000000w1/invitations': {
        body: { items: [], nextCursor: null },
      },
    });
    renderApp('/w/acme/members');
    expect(await screen.findByRole('combobox', { name: 'Role of Priya Natarajan' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Invite' })).toBeInTheDocument();
    expect(await screen.findByText('No pending invitations.')).toBeInTheDocument();
  });

  it('shows plain members read-only roles and only lets them leave', async () => {
    mockApi({
      'POST /api/auth/refresh': { body: sessionBody() },
      'GET /api/workspaces': { body: { items: [workspace({ role: 'MEMBER' })] } },
      'GET /api/workspaces/01936f6e-7b1a-7c00-8000-0000000000w1/members': {
        body: {
          items: [
            member('u-owner', 'Olivia Owner', 'OWNER'),
            member(authUser.id, 'Ava Chen', 'MEMBER', authUser.email),
          ],
          nextCursor: null,
        },
      },
    });
    renderApp('/w/acme/members');
    const section = await screen.findByRole('region', { name: 'Current members' });
    await within(section).findByText('Olivia Owner');
    expect(within(section).queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Invite' })).toBeNull();
    expect(
      within(section)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Leave']);
  });
});

describe('navigation', () => {
  it('marks the current page in the sidebar', async () => {
    mockApi({
      'POST /api/auth/refresh': { body: sessionBody() },
      'GET /api/workspaces': { body: { items: [workspace()] } },
    });
    renderApp('/w/acme/settings');
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeVisible();
    const nav = screen.getAllByRole('navigation', { name: 'Workspace' })[0];
    if (!nav) throw new Error('no sidebar');
    expect(within(nav).getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'Members' })).not.toHaveAttribute('aria-current');
  });
});

describe('appearance', () => {
  it('switches to dark mode from the account menu and remembers it', async () => {
    mockApi({
      'POST /api/auth/refresh': { body: sessionBody() },
      'GET /api/workspaces': { body: { items: [workspace({ role: 'MEMBER' })] } },
      'GET /api/workspaces/01936f6e-7b1a-7c00-8000-0000000000w1/members': { body: acmeMembers },
    });
    renderApp('/w/acme/members');
    const [trigger] = await screen.findAllByRole('button', { name: 'Account and appearance' });
    if (!trigger) throw new Error('no account menu');
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Dark theme' }));
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'));
    expect(window.localStorage.getItem(STORAGE_KEYS.theme)).toBe('dark');
  });
});
