import { expect, test } from '@playwright/test';
import {
  cardsIn,
  column,
  demoUser,
  fillRegistration,
  freshEmail,
  keyboardMove,
  latestEmail,
} from './helpers';

test('two people on one board see each other’s changes live', async ({ browser }) => {
  const ava = await demoUser(browser, 'ava@devflow.dev');
  const priya = await demoUser(browser, 'priya@devflow.dev');
  for (const page of [ava, priya]) {
    await page.getByRole('link', { name: 'Projects', exact: true }).click();
    await page.getByRole('link', { name: /Public API v2/ }).click();
    await expect(column(page, 'To do').getByRole('button').first()).toBeVisible();
  }

  // Ava moves the first "To do" card into "In review" with the keyboard.
  const [card] = await cardsIn(ava, 'To do');
  if (!card) throw new Error('fixture: no task in To do');
  await keyboardMove(ava, card, ['ArrowRight', 'ArrowRight']);
  await expect.poll(() => cardsIn(ava, 'In review')).toContain(card);

  // Priya never reloads.
  await expect.poll(() => cardsIn(priya, 'In review')).toContain(card);
  await expect.poll(() => cardsIn(priya, 'To do')).not.toContain(card);

  // A comment from Priya shows up in Ava's open task panel.
  await ava.getByRole('button', { name: card, exact: true }).click();
  const panel = ava.getByRole('dialog', { name: card });
  await expect(panel.getByLabel('Write a comment')).toBeVisible();
  await priya.getByRole('button', { name: card, exact: true }).click();
  const text = `Reviewing now (${Date.now()})`;
  await priya.getByLabel('Write a comment').fill(text);
  await priya.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(panel.getByText(text, { exact: true })).toBeVisible();
});

test('an invited person joins through the emailed link', async ({ browser }) => {
  const admin = await demoUser(browser, 'ava@devflow.dev');
  const email = freshEmail('invitee');

  await admin.getByRole('link', { name: 'Members' }).click();
  await admin.getByRole('button', { name: 'Invite' }).click();
  const dialog = admin.getByRole('dialog', { name: 'Invite a teammate' });
  await dialog.getByLabel('Email').fill(email);
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  await expect(dialog.getByText(`Invitation sent to ${email}.`)).toBeVisible();

  const body = await latestEmail(email);
  const link = /https?:\/\/\S+\/invite#token=[\w-]+/.exec(body)?.[0];
  expect(link, 'invitation link in the email').toBeTruthy();

  // The invitee has no account yet.
  const invitee = await (await browser.newContext()).newPage();
  await invitee.goto(new URL(link ?? '').pathname + new URL(link ?? '').hash);
  await expect(invitee.getByRole('heading', { name: 'Join Acme Product' })).toBeVisible();
  await invitee.getByRole('link', { name: 'Create account' }).click();
  await expect(invitee.getByLabel('Email')).toHaveValue(email);
  // Register on the page the invitation led to, so it brings us back to accept.
  await fillRegistration(invitee, 'Ivy Invitee', email);
  await invitee.getByRole('button', { name: 'Accept and join' }).click();
  await expect(invitee.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  await expect(
    invitee.getByRole('button', { name: /Switch workspace \(current: Acme Product\)/ }),
  ).toBeVisible();

  // The admin sees the new member.
  await admin.reload();
  await expect(admin.getByText(email)).toBeVisible();
});
