import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ValidationError } from './errors.js';
import { validateRequest } from './validation.js';

const fakeRequest = (parts: Partial<Pick<Request, 'body' | 'query' | 'params'>>) =>
  ({ body: undefined, query: {}, params: {}, ...parts }) as unknown as Request;

const schemas = {
  params: z.object({ id: z.uuid() }),
  query: z.object({ limit: z.coerce.number().int().default(20) }),
  body: z.object({ title: z.string().trim().min(1) }),
};

describe('validateRequest', () => {
  it('returns parsed values with coercion, trimming and defaults applied', () => {
    const req = fakeRequest({
      params: { id: '01936f6e-7b1a-7c00-8000-000000000001' },
      query: {},
      body: { title: '  Ship it  ' },
    });
    expect(validateRequest(req, schemas)).toEqual({
      params: { id: '01936f6e-7b1a-7c00-8000-000000000001' },
      query: { limit: 20 },
      body: { title: 'Ship it' },
    });
  });

  it('reports problems from every part at once, with dotted paths', () => {
    const req = fakeRequest({
      params: { id: 'nope' },
      query: { limit: 'x' },
      body: { title: ' ' },
    });
    let caught: unknown;
    try {
      validateRequest(req, schemas);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    const paths = (caught as ValidationError).issues.map((i) => i.path);
    expect(paths).toEqual(['params.id', 'query.limit', 'body.title']);
  });

  it('treats a missing body as an empty object', () => {
    expect(() => validateRequest(fakeRequest({}), { body: schemas.body })).toThrow(ValidationError);
  });

  it('strips unknown keys so they never reach the database layer', () => {
    const req = fakeRequest({ body: { title: 'ok', workspaceId: 'injected', isAdmin: true } });
    expect(validateRequest(req, { body: schemas.body }).body).toEqual({ title: 'ok' });
  });
});
