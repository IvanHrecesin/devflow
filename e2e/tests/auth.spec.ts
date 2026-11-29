import { expect, test } from '@playwright/test';
import { freshEmail, register, signIn } from './helpers';

test.describe('authentication', () => {
  test('a new user registers, creates a workspace, signs out and back in', async ({ page }) => {
    const email = freshEmail('auth');
    await register(page, 'Erin Example', email);
    await expect(page.getByRole('heading', { name: 'Create your first workspace' })).toBeVisible();

    await page.getByLabel('Workspace name').fill('Erin Labs');
    await expect(page.getByLabel('URL')).toHaveValue('erin-labs');
    await page.getByLabel('URL').fill(`erin-${Date.now()}`);
    await page.getByRole('button', { name: 'Create workspace' }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();

    // The session survives a reload (refresh cookie → new access token).
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Account and appearance' }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Sign in to DevFlow' })).toBeVisible();

    // Signed out means signed out: protected pages bounce to sign-in.
    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);

    await signIn(page, email, 'correct horse battery');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  });

  test('wrong credentials show one generic message', async ({ page }) => {
    await signIn(page, 'ava@devflow.dev', 'not the password');
    await expect(page.getByRole('alert')).toHaveText('Invalid email or password.');
    await signIn(page, 'nobody-here@example.com', 'whatever');
    await expect(page.getByRole('alert')).toHaveText('Invalid email or password.');
  });

  test('a deep link survives the detour through sign-in', async ({ page }) => {
    await page.goto('/w/acme/search?priority=URGENT');
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.getByLabel('Email').fill('ava@devflow.dev');
    await page.getByLabel('Password').fill('devflow-demo');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/w\/acme\/search\?priority=URGENT$/);
    await expect(page.getByLabel('Priority')).toHaveValue('URGENT');
  });
});
