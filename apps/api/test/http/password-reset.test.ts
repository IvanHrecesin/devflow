import type { ApiErrorBody } from '@devflow/shared';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../../src/lib/tokens.js';
import { createTestApp, TEST_WEB_ORIGIN } from '../helpers/app.js';
import { login, me, refresh, register } from '../helpers/auth.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import { MemoryMailer } from '../helpers/mailer.js';

const prisma = getTestPrisma();
const NEW_PASSWORD = 'a brand new passphrase';
let app: Express;
let mailer: MemoryMailer;

beforeEach(async () => {
  await resetDatabase();
  mailer = new MemoryMailer();
  app = createTestApp({ mailer });
});

afterAll(async () => {
  await disconnectTestPrisma();
});

function requestReset(email: string) {
  return request(app).post('/api/auth/password-reset/request').send({ email });
}

function confirmReset(token: string, password = NEW_PASSWORD) {
  return request(app).post('/api/auth/password-reset/confirm').send({ token, password });
}

/** Pulls the token out of the emailed link (it lives in the URL fragment). */
function tokenFromLastEmail(to: string): string {
  const text = mailer.lastTo(to)?.text ?? '';
  const match = /\/reset-password#token=([A-Za-z0-9_-]+)/.exec(text);
  if (!match?.[1]) throw new Error(`no reset link emailed to ${to}`);
  return match[1];
}

describe('POST /api/auth/password-reset/request', () => {
  it('emails a link to the web app and stores only a hash of the token', async () => {
    await register(app);
    await requestReset('ADA@example.com').expect(202);

    const message = mailer.lastTo('ada@example.com');
    expect(message?.subject).toMatch(/reset/i);
    expect(message?.text).toContain(`${TEST_WEB_ORIGIN}/reset-password#token=`);

    const token = tokenFromLastEmail('ada@example.com');
    const stored = await prisma.passwordResetToken.findFirstOrThrow();
    expect(stored.tokenHash).toBe(hashToken(token));
    const ttlMinutes = (stored.expiresAt.getTime() - stored.createdAt.getTime()) / 60_000;
    expect(ttlMinutes).toBeCloseTo(30, 0);
  });

  it('answers identically for an unknown email and sends nothing', async () => {
    const res = await requestReset('nobody@example.com').expect(202);
    expect(res.text).toBe('');
    expect(mailer.sent).toHaveLength(0);
    expect(await prisma.passwordResetToken.count()).toBe(0);
  });

  it('invalidates older links when a new one is requested', async () => {
    await register(app);
    await requestReset('ada@example.com').expect(202);
    const first = tokenFromLastEmail('ada@example.com');
    await requestReset('ada@example.com').expect(202);
    const second = tokenFromLastEmail('ada@example.com');

    await confirmReset(first).expect(400);
    await confirmReset(second).expect(204);
  });

  it('still answers 202 when the mail server fails', async () => {
    await register(app);
    const failing = createTestApp({
      mailer: { send: () => Promise.reject(new Error('SMTP down')), close: () => {} },
    });
    await request(failing)
      .post('/api/auth/password-reset/request')
      .send({ email: 'ada@example.com' })
      .expect(202);
  });
});

describe('POST /api/auth/password-reset/confirm', () => {
  it('sets the new password and signs out every session', async () => {
    const session = await register(app);
    await requestReset('ada@example.com').expect(202);
    await confirmReset(tokenFromLastEmail('ada@example.com')).expect(204);

    await me(app, session.accessToken).expect(401);
    await refresh(app, session.refreshToken).expect(401);

    await request(app)
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: 'correct horse battery' })
      .expect(401);
    await login(app, 'ada@example.com', NEW_PASSWORD);
  });

  it('works only once', async () => {
    await register(app);
    await requestReset('ada@example.com').expect(202);
    const token = tokenFromLastEmail('ada@example.com');
    await confirmReset(token).expect(204);
    const res = await confirmReset(token, 'yet another passphrase').expect(400);
    expect((res.body as ApiErrorBody).error.message).toMatch(/invalid or has expired/);
  });

  it('rejects an expired token', async () => {
    await register(app);
    await requestReset('ada@example.com').expect(202);
    await prisma.passwordResetToken.updateMany({
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await confirmReset(tokenFromLastEmail('ada@example.com')).expect(400);
  });

  it('rejects an unknown token and a weak password', async () => {
    await confirmReset('made-up-token').expect(400);
    const res = await confirmReset('made-up-token', 'short').expect(400);
    expect((res.body as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');
  });
});

describe('rate limiting', () => {
  it('blocks repeated failed sign-ins with a 429 envelope', async () => {
    await register(app);
    const attempt = () =>
      request(app)
        .post('/api/auth/login')
        .send({ email: 'ada@example.com', password: 'wrong password' });

    for (let i = 0; i < 10; i++) await attempt().expect(401);
    const blocked = await attempt().expect(429);
    expect((blocked.body as ApiErrorBody).error.code).toBe('RATE_LIMITED');
    expect(blocked.headers.ratelimit).toBeDefined();

    // Even the right password is refused until the window passes.
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: 'correct horse battery' })
      .expect(429);
  });

  it('does not count successful sign-ins', async () => {
    await register(app);
    for (let i = 0; i < 12; i++) await login(app, 'ada@example.com');
  });

  it('limits reset emails per address', async () => {
    await register(app);
    for (let i = 0; i < 3; i++) await requestReset('ada@example.com').expect(202);
    await requestReset('ADA@example.com').expect(429);
    expect(mailer.sent).toHaveLength(3);
  });

  it('does not apply to the rest of the API', async () => {
    for (let i = 0; i < 12; i++) await request(app).get('/api/health').expect(200);
  });
});
