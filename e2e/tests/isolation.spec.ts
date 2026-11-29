import { expect, test, type APIRequestContext } from '@playwright/test';
import { demoUser } from './helpers';

async function token(request: APIRequestContext, email: string): Promise<string> {
  const res = await request.post('/api/auth/login', { data: { email, password: 'devflow-demo' } });
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { accessToken: string }).accessToken;
}

test.describe('workspace isolation', () => {
  test('someone outside a workspace cannot open it in the app', async ({ browser }) => {
    // Northwind belongs to Leo; Ava owns Acme but has no access to Northwind.
    const ava = await demoUser(browser, 'ava@devflow.dev');
    await ava.goto('/w/northwind/dashboard');
    await expect(ava.getByRole('heading', { name: 'Workspace not found' })).toBeVisible();
  });

  test('the API answers 404 for another workspaceâ€™s data, whatever the role', async ({
    request,
  }) => {
    const leo = await token(request, 'leo@devflow.dev');
    const ava = await token(request, 'ava@devflow.dev');
    const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

    const leoWorkspaces = (await (
      await request.get('/api/workspaces', { headers: auth(leo) })
    ).json()) as { items: { id: string; slug: string }[] };
    const northwind = leoWorkspaces.items.find((w) => w.slug === 'northwind');
    expect(northwind).toBeTruthy();
    const base = `/api/workspaces/${northwind?.id ?? ''}`;

    // Ava (owner of Acme) probing Leo's Northwind workspace.
    for (const path of [
      '',
      '/members',
      '/projects',
      '/tasks',
      '/dashboard',
      '/activity',
      '/labels',
    ]) {
      const res = await request.get(`${base}${path}`, { headers: auth(ava) });
      expect(res.status(), `GET ${path || '/'}`).toBe(404);
    }
    const write = await request.post(`${base}/projects`, {
      headers: auth(ava),
      data: { key: 'PWN', name: 'Not yours' },
    });
    expect(write.status()).toBe(404);

    // And no token at all is simply unauthorized.
    expect((await request.get(`${base}/tasks`)).status()).toBe(401);
  });
});
