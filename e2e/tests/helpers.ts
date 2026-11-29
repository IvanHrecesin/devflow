import { expect, type Browser, type Page } from '@playwright/test';
import { MAILPIT_URL } from '../env';

export const DEMO_PASSWORD = 'devflow-demo';

/** A unique, valid email for a user created by this test run. */
export function freshEmail(label: string): string {
  return `e2e-${label}-${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`;
}

export async function signIn(page: Page, email: string, password = DEMO_PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** A fresh browser context signed in as a seeded demo user, on the dashboard. */
export async function demoUser(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, email);
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
  return page;
}

/** Fills in and submits the registration form on the current page. */
export async function fillRegistration(
  page: Page,
  name: string,
  email: string,
  password = 'correct horse battery',
) {
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
}

export async function register(
  page: Page,
  name: string,
  email: string,
  password = 'correct horse battery',
) {
  await page.goto('/register');
  await fillRegistration(page, name, email, password);
}

export const column = (page: Page, name: string) =>
  page.getByRole('region', { name: new RegExp(`^${name}`) });

/** Card labels ("WEB-1: Title") in a board column, top to bottom. */
export async function cardsIn(page: Page, name: string): Promise<string[]> {
  return column(page, name)
    .getByRole('button', { name: /^[A-Z][A-Z0-9]+-\d+: / })
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
}

/** Drags with the mouse in small steps, as a person would (dnd-kit needs movement). */
export async function dragTo(
  page: Page,
  from: ReturnType<Page['locator']>,
  to: ReturnType<Page['locator']>,
) {
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  if (!a || !b) throw new Error('drag: element not visible');
  const start = { x: a.x + a.width / 2, y: a.y + a.height / 2 };
  const end = { x: b.x + b.width / 2, y: b.y + Math.min(b.height / 2, 60) };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(
      start.x + ((end.x - start.x) * i) / 12,
      start.y + ((end.y - start.y) * i) / 12,
    );
  }
  await page.mouse.up();
}

/** The newest email Mailpit caught for `to`, as plain text. */
export async function latestEmail(to: string): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const search = (await (
      await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=1`)
    ).json()) as { messages?: { ID: string }[] };
    const id = search.messages?.[0]?.ID;
    if (id) {
      const message = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${id}`)).json()) as {
        Text: string;
      };
      return message.Text;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No email for ${to} in Mailpit`);
}

type Arrow = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

/**
 * Moves a card with the keyboard only, the way a screen-reader user would:
 * Space to pick up, arrows, Space to drop. Each step waits for the live
 * announcement, which also checks that the announcements are made.
 */
export async function keyboardMove(page: Page, cardName: string, steps: Arrow[]) {
  const live = page.getByRole('status').filter({ hasText: /Picked up|is over|Dropped|Cancelled/ });
  await page.getByRole('button', { name: cardName, exact: true }).focus();
  await page.keyboard.press('Space');
  // "Picked up…" is immediately followed by "…is over <column>", so accept either.
  await expect(live).toContainText(/Picked up|is over/);
  for (const key of steps) {
    const before = await live.textContent();
    await page.keyboard.press(key);
    await expect.poll(() => live.textContent()).not.toBe(before);
  }
  await page.keyboard.press('Space');
  await expect(live).toContainText('Dropped');
}
