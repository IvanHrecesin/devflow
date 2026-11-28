import type { ApiErrorBody } from '@devflow/shared';
import express from 'express';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { forbidden } from '../../src/lib/errors.js';
import { createLogger } from '../../src/lib/logger.js';
import { validateRequest } from '../../src/lib/validation.js';
import { errorHandler } from '../../src/middleware/error-handler.js';

/**
 * A minimal app with deliberately failing routes, wired with the same
 * middleware order as the real one, to prove behaviour end to end over HTTP.
 */
function buildApp() {
  const app = express();
  app.use(pinoHttp({ logger: createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'info' }) }));
  app.use(express.json());

  app.get('/sync-throw', () => {
    throw new Error('DB password is hunter2 at /srv/app/src/secret.ts:42');
  });
  app.get('/async-throw', async () => {
    await Promise.resolve();
    throw new TypeError("Cannot read properties of undefined (reading 'id')");
  });
  app.get('/forbidden', () => {
    throw forbidden();
  });
  app.post('/tasks/:id', (req, res) => {
    const { params, body } = validateRequest(req, {
      params: z.object({ id: z.uuid() }),
      body: z.object({ title: z.string().min(1), estimate: z.number().int().min(0).optional() }),
    });
    res.json({ params, body });
  });

  app.use(errorHandler);
  return app;
}

const app = buildApp();

describe('unexpected errors', () => {
  it.each(['/sync-throw', '/async-throw'])(
    '%s returns a generic 500 with no internals',
    async (path) => {
      const res = await request(app).get(path).expect(500);
      const { requestId, ...rest } = (res.body as ApiErrorBody).error;
      expect(rest).toEqual({
        code: 'INTERNAL_ERROR',
        message: 'Something went wrong. Please try again.',
      });
      expect(typeof requestId).toBe('string');
      expect(res.text).not.toMatch(/hunter2|secret\.ts|TypeError|reading 'id'/);
    },
  );
});

describe('expected errors', () => {
  it('keeps the status and message of AppErrors', async () => {
    const res = await request(app).get('/forbidden').expect(403);
    expect((res.body as ApiErrorBody).error).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('returns field-level details for invalid input', async () => {
    const res = await request(app)
      .post('/tasks/not-a-uuid')
      .send({ title: '', estimate: -1 })
      .expect(400);
    const { error } = res.body as ApiErrorBody;
    expect(error.code).toBe('VALIDATION_ERROR');
    expect((error.details as { path: string }[]).map((d) => d.path)).toEqual([
      'params.id',
      'body.title',
      'body.estimate',
    ]);
  });

  it('passes valid, parsed input to the handler', async () => {
    const id = '01936f6e-7b1a-7c00-8000-000000000001';
    const res = await request(app)
      .post(`/tasks/${id}`)
      .send({ title: 'Ship', extra: 'dropped' })
      .expect(200);
    expect(res.body).toEqual({ params: { id }, body: { title: 'Ship' } });
  });
});
