import type { ApiErrorBody, MeResponse } from '@devflow/shared';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../../src/lib/tokens.js';
import { signAccessToken, verifyAccessToken } from '../../src/modules/auth/access-token.js';
import { REFRESH_REUSE_GRACE_MS } from '../../src/modules/auth/auth.service.js';
import { createTestApp, createTestEnv, TEST_WEB_ORIGIN } from '../helpers/app.js';
import {
  cookieHeader,
  login,
  me,
  refresh,
  refreshCookieOf,
  register,
  signedIn,
  TEST_PASSWORD,
} from '../helpers/auth.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';

const prisma = getTestPrisma();
const env = createTestEnv();
let app: Express;

// A fresh app per test also means fresh rate-limit counters.
beforeEach(async () => {
  await resetDatabase();
  app = createTestApp();
});

afterAll(async () => {
  await disconnectTestPrisma();
});

const codeOf = (body: unknown) => (body as ApiErrorBody).error.code;

describe('POST /api/auth/register', () => {
  it('creates the account, signs in and sets a locked-down refresh cookie', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: ' Ada Lovelace ', email: 'Ada@Example.com', password: TEST_PASSWORD })
      .expect(201);

    const { body } = signedIn(res);
    expect(body.user).toMatchObject({ name: 'Ada Lovelace', email: 'ada@example.com' });
    expect(body.expiresIn).toBe(env.ACCESS_TOKEN_TTL_SECONDS);
    expect(JSON.stringify(body)).not.toMatch(/password|hash/i);

    const cookie = refreshCookieOf(res);
    expect(cookie?.attributes.has('httponly')).toBe(true);
    expect(cookie?.attributes.get('samesite')).toBe('Strict');
    expect(cookie?.attributes.get('path')).toBe('/api/auth');
    expect(cookie?.attributes.has('expires')).toBe(true);
    // The test origin is plain HTTP, so Secure is off (see refresh-cookie.ts).
    expect(cookie?.attributes.has('secure')).toBe(false);
  });

  it('marks the cookie Secure when the web app is served over HTTPS', async () => {
    const httpsApp = createTestApp({
      env: createTestEnv({ WEB_ORIGIN: 'https://app.devflow.example' }),
    });
    const res = await request(httpsApp)
      .post('/api/auth/register')
      .send({ name: 'Ada', email: 'ada@example.com', password: TEST_PASSWORD })
      .expect(201);
    expect(refreshCookieOf(res)?.attributes.has('secure')).toBe(true);
  });

  it('stores an Argon2id hash and only a hash of the refresh token', async () => {
    const { refreshToken } = await register(app);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'ada@example.com' } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);

    const sessions = await prisma.session.findMany({ where: { userId: user.id } });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.tokenHash).toBe(hashToken(refreshToken));
    expect(sessions[0]?.userAgent).toBeNull(); // Supertest sends no User-Agent
  });

  it('rejects a duplicate email regardless of case', async () => {
    await register(app);
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Imposter', email: 'ADA@example.com', password: TEST_PASSWORD })
      .expect(409);
    expect(codeOf(res.body)).toBe('CONFLICT');
    expect(await prisma.user.count()).toBe(1);
  });

  it('reports every invalid field', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: '', email: 'nope', password: 'short' })
      .expect(400);
    const details = (res.body as ApiErrorBody).error.details as { path: string }[];
    expect(details.map((d) => d.path)).toEqual(['body.name', 'body.email', 'body.password']);
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    await register(app);
  });

  it('signs in with a case-insensitive email', async () => {
    const { body, accessToken } = await login(app, 'ADA@example.com');
    expect(body.user.email).toBe('ada@example.com');
    await me(app, accessToken).expect(200);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ada@example.com', password: 'wrong password' })
      .expect(401);
    const unknown = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'wrong password' })
      .expect(401);

    // Everything except the per-request id must match.
    const strip = (body: unknown) => {
      const { code, message, details } = (body as ApiErrorBody).error;
      return { code, message, details };
    };
    expect(strip(wrong.body)).toEqual(strip(unknown.body));
    expect(refreshCookieOf(wrong)).toBeUndefined();
  });

  it('starts an independent session family on each sign-in', async () => {
    const first = await login(app, 'ada@example.com');
    const second = await login(app, 'ada@example.com');
    expect(first.refreshToken).not.toBe(second.refreshToken);
    const families = await prisma.session.findMany({ distinct: ['familyId'] });
    expect(families).toHaveLength(3); // register + two logins
  });

  it('cleans up expired sessions of the user', async () => {
    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await login(app, 'ada@example.com');
    expect(await prisma.session.count()).toBe(1);
  });
});

describe('GET /api/auth/me', () => {
  it('returns the current user for a valid access token', async () => {
    const { accessToken, body } = await register(app);
    const res = await me(app, accessToken).expect(200);
    expect((res.body as MeResponse).user).toEqual(body.user);
  });

  it.each([
    ['no header', undefined],
    ['the wrong scheme', 'Basic YWRhOnB3'],
    ['a garbage token', 'Bearer not.a.token'],
  ])('rejects %s with 401', async (_label, header) => {
    const req = request(app).get('/api/auth/me');
    const res = await (header ? req.set('Authorization', header) : req).expect(401);
    expect(codeOf(res.body)).toBe('UNAUTHORIZED');
  });

  it('rejects an expired access token', async () => {
    const { accessToken } = await register(app);
    const claims = await verifyAccessToken(accessToken, env.JWT_ACCESS_SECRET);
    if (!claims) throw new Error('expected a valid token');
    const expired = await signAccessToken(
      claims,
      { secret: env.JWT_ACCESS_SECRET, ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS },
      new Date(Date.now() - 60 * 60 * 1000),
    );
    await me(app, expired).expect(401);
  });

  it('rejects a token signed with another secret', async () => {
    const otherApp = createTestApp({
      env: createTestEnv({ JWT_ACCESS_SECRET: 'a-completely-different-secret-of-32-chars' }),
    });
    const { accessToken } = await register(otherApp);
    await me(app, accessToken).expect(401);
  });

  it('rejects the token once the user is deleted', async () => {
    const { accessToken } = await register(app);
    await prisma.user.deleteMany();
    await me(app, accessToken).expect(401);
  });
});

describe('POST /api/auth/refresh', () => {
  it('rotates the refresh token and issues a working access token', async () => {
    const first = await register(app);
    const second = signedIn(await refresh(app, first.refreshToken).expect(200));

    expect(second.refreshToken).not.toBe(first.refreshToken);
    await me(app, second.accessToken).expect(200);

    const old = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: hashToken(first.refreshToken) },
    });
    const replacement = await prisma.session.findUniqueOrThrow({
      where: { tokenHash: hashToken(second.refreshToken) },
    });
    expect(old.revokedAt).not.toBeNull();
    expect(old.replacedById).toBe(replacement.id);
    expect(replacement.familyId).toBe(old.familyId);
  });

  it('keeps access tokens issued before the rotation valid', async () => {
    const first = await register(app);
    await refresh(app, first.refreshToken).expect(200);
    await me(app, first.accessToken).expect(200);
  });

  it('revokes the whole family when a rotated token is replayed', async () => {
    const first = await register(app);
    const second = signedIn(await refresh(app, first.refreshToken).expect(200));

    // Age the rotation past the grace window: this is now a replay, not a race.
    await prisma.session.update({
      where: { tokenHash: hashToken(first.refreshToken) },
      data: { revokedAt: new Date(Date.now() - REFRESH_REUSE_GRACE_MS - 1000) },
    });

    const replay = await refresh(app, first.refreshToken).expect(401);
    expect(refreshCookieOf(replay)?.value).toBe(''); // cookie cleared

    // The legitimate holder is signed out too, including their access token.
    await refresh(app, second.refreshToken).expect(401);
    await me(app, second.accessToken).expect(401);
    expect(await prisma.session.count({ where: { revokedAt: null } })).toBe(0);
  });

  it('treats a replay inside the grace window as a race, not theft', async () => {
    const first = await register(app);
    const second = signedIn(await refresh(app, first.refreshToken).expect(200));
    await refresh(app, first.refreshToken).expect(401);
    await refresh(app, second.refreshToken).expect(200);
  });

  it('rejects an expired session', async () => {
    const { refreshToken } = await register(app);
    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await refresh(app, refreshToken).expect(401);
  });

  it('rejects a missing or unknown cookie', async () => {
    await request(app).post('/api/auth/refresh').set('Origin', TEST_WEB_ORIGIN).expect(401);
    await refresh(app, 'not-a-real-token').expect(401);
  });

  it.each([
    ['a foreign origin', 'https://evil.example'],
    ['a missing origin', undefined],
  ])('refuses %s with 403 without consuming the token', async (_label, origin) => {
    const { refreshToken } = await register(app);
    const req = request(app).post('/api/auth/refresh').set('Cookie', cookieHeader(refreshToken));
    const res = await (origin ? req.set('Origin', origin) : req).expect(403);
    expect(codeOf(res.body)).toBe('FORBIDDEN');
    await refresh(app, refreshToken).expect(200);
  });
});

describe('POST /api/auth/logout', () => {
  function logout(refreshToken?: string) {
    const req = request(app).post('/api/auth/logout').set('Origin', TEST_WEB_ORIGIN);
    return refreshToken ? req.set('Cookie', cookieHeader(refreshToken)) : req;
  }

  it('revokes the session, clears the cookie and invalidates the access token', async () => {
    const { accessToken, refreshToken } = await register(app);
    const res = await logout(refreshToken).expect(204);

    const cleared = refreshCookieOf(res);
    expect(cleared?.value).toBe('');
    expect(cleared?.attributes.get('path')).toBe('/api/auth');

    await refresh(app, refreshToken).expect(401);
    await me(app, accessToken).expect(401);
  });

  it('leaves other sessions of the same user signed in', async () => {
    const laptop = await register(app);
    const phone = await login(app, 'ada@example.com');
    await logout(laptop.refreshToken).expect(204);
    await me(app, phone.accessToken).expect(200);
    await refresh(app, phone.refreshToken).expect(200);
  });

  it('is idempotent without a cookie', async () => {
    await logout().expect(204);
  });

  it('requires the web origin', async () => {
    await request(app).post('/api/auth/logout').set('Origin', 'https://evil.example').expect(403);
  });
});
