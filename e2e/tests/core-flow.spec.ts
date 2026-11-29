import { expect, test } from '@playwright/test';
import { cardsIn, column, dragTo, freshEmail, keyboardMove, register } from './helpers';

/**
 * The definition of done, end to end: register, create a workspace, a
 * project and tasks, move tasks on the board, comment, and see the
 * dashboard reflect it.
 */
test('a new team gets from sign-up to a working board', async ({ page }) => {
  await register(page, 'Nora New', freshEmail('core'));
  await page.getByLabel('Workspace name').fill('Nora Team');
  await page.getByLabel('URL').fill(`nora-${Date.now()}`);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await expect(page.getByText('No active projects.')).toBeVisible();

  // Project
  await page.getByRole('link', { name: 'Projects', exact: true }).click();
  await page.getByRole('button', { name: 'New project' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New project' });
  await dialog.getByLabel('Name').fill('Launch Site');
  await expect(dialog.getByLabel('Key')).toHaveValue('LS');
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { name: 'Launch Site' })).toBeVisible();

  // Tasks via quick add
  const todo = column(page, 'To do');
  await todo.getByRole('button', { name: /Add task/ }).click();
  await page.getByLabel('New task title in To do').fill('Write the landing copy');
  await page.keyboard.press('Enter');
  await page.getByLabel('New task title in To do').fill('Pick a domain');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => cardsIn(page, 'To do'))
    .toEqual(['LS-1: Write the landing copy', 'LS-2: Pick a domain']);

  // Drag LS-1 to In progress (mouse)…
  await dragTo(
    page,
    page.getByRole('button', { name: 'LS-1: Write the landing copy' }),
    column(page, 'In progress'),
  );
  await expect.poll(() => cardsIn(page, 'In progress')).toEqual(['LS-1: Write the landing copy']);

  // …and LS-2 to Done with the keyboard only.
  // To do → In progress → In review → Done
  await keyboardMove(page, 'LS-2: Pick a domain', ['ArrowRight', 'ArrowRight', 'ArrowRight']);
  await expect.poll(() => cardsIn(page, 'Done')).toEqual(['LS-2: Pick a domain']);

  // Moves were saved, not just drawn.
  await page.reload();
  await expect.poll(() => cardsIn(page, 'In progress')).toEqual(['LS-1: Write the landing copy']);
  await expect.poll(() => cardsIn(page, 'Done')).toEqual(['LS-2: Pick a domain']);

  // Comment on a task
  await page.getByRole('button', { name: 'LS-1: Write the landing copy' }).click();
  const panel = page.getByRole('dialog', { name: 'LS-1: Write the landing copy' });
  await panel.getByLabel('Write a comment').fill('Draft is in the shared folder.');
  await panel.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(panel.getByText('Draft is in the shared folder.', { exact: true })).toBeVisible();
  await expect(panel.getByText(/moved this task from To do to In progress/)).toBeVisible();
  await panel.getByRole('button', { name: 'Close task' }).click();
  await expect(page.getByRole('button', { name: /LS-1: Write the landing copy/ })).toContainText(
    '1',
  );

  // Dashboard reflects it
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByRole('progressbar', { name: 'Launch Site progress' })).toHaveAttribute(
    'aria-valuenow',
    '50',
  );
  await expect(page.getByRole('img', { name: 'In progress: 1 task' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Done: 1 task' })).toBeVisible();
});
