import type { ApiErrorBody, HealthResponse } from '@devflow/shared';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '../../src/lib/prisma.js';
import { createTestApp, TEST_WEB_ORIGIN } from '../helpers/app.js';
import { disconnectTestPrisma } from '../helpers/db.js';

const app = createTestApp();

afterAll(async () => {
  await disconnectTestPrisma();
});

function expectErrorEnvelope(body: unknown, code: string) {
  const { error } = body as ApiErrorBody;
  expect(error.code).toBe(code);
  expect(typeof error.message).toBe('string');
  expect(error.requestId).toEqual(expect.any(String));
  expect(JSON.stringify(body)).not.toMatch(/stack|node_modules|\.ts:\d+/);
}

describe('GET /api/health', () => {
  it('reports ok when the database answers', async () => {
    const res = await request(app).get('/api/health').expect(200);
    expect(res.body).toMatchObject<Partial<HealthResponse>>({ status: 'ok', database: 'ok' });
  });

  it('returns 503 without leaking the cause when the database is down', async () => {
    const brokenPrisma = {
      $queryRaw: () => Promise.reject(new Error('connect ECONNREFUSED 127.0.0.1:5433')),
    } as unknown as PrismaClient;
    const res = await request(createTestApp({ prisma: brokenPrisma }))
      .get('/api/health')
      .expect(503);
    expect(res.body).toMatchObject({ status: 'degraded', database: 'unavailable' });
    expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED');
  });
});

describe('error envelope', () => {
  it('returns a JSON 404 for unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist').expect(404);
    expectErrorEnvelope(res.body, 'NOT_FOUND');
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"title": ')
      .expect(400);
    expectErrorEnvelope(res.body, 'BAD_REQUEST');
  });

  it('rejects bodies over the size limit with 413', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ text: 'x'.repeat(200 * 1024) }))
      .expect(413);
    expectErrorEnvelope(res.body, 'PAYLOAD_TOO_LARGE');
  });

  it.each([
    ['text/plain', 'hello'],
    ['application/x-www-form-urlencoded', 'a=1'],
  ])('rejects %s bodies with 415 (blocks form-based CSRF)', async (type, payload) => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', type)
      .send(payload)
      .expect(415);
    expectErrorEnvelope(res.body, 'UNSUPPORTED_MEDIA_TYPE');
  });
});

describe('security headers', () => {
  it('sets helmet defaults and disables caching', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['strict-transport-security']).toContain('max-age=');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('CORS', () => {
  it('allows the configured web origin with credentials', async () => {
    const res = await request(app)
      .options('/api/health')
      .set('Origin', TEST_WEB_ORIGIN)
      .set('Access-Control-Request-Method', 'PATCH')
      .set('Access-Control-Request-Headers', 'content-type,authorization')
      .expect(204);
    expect(res.headers['access-control-allow-origin']).toBe(TEST_WEB_ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers['access-control-allow-methods']).toContain('PATCH');
  });

  it('never reflects another origin', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).not.toBe('https://evil.example');
  });
});

describe('request ids', () => {
  it('generates one per request and returns it in a header', async () => {
    const [a, b] = await Promise.all([
      request(app).get('/api/health'),
      request(app).get('/api/health'),
    ]);
    expect(a.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(a.headers['x-request-id']).not.toBe(b.headers['x-request-id']);
  });

  it('reuses a well-formed upstream id and replaces a malformed one', async () => {
    const good = await request(app).get('/api/health').set('X-Request-Id', 'lb-trace-12345');
    expect(good.headers['x-request-id']).toBe('lb-trace-12345');

    const bad = await request(app)
      .get('/api/health')
      .set('X-Request-Id', '<script>alert(1)</script>');
    expect(bad.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('includes the id in error bodies', async () => {
    const res = await request(app).get('/api/nope').set('X-Request-Id', 'trace-abcdef12');
    expect((res.body as ApiErrorBody).error.requestId).toBe('trace-abcdef12');
  });
});
