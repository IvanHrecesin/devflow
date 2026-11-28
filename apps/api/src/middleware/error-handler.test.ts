import { describe, expect, it } from 'vitest';
import { AppError, conflict, notFound, ValidationError } from '../lib/errors.js';
import { Prisma } from '../lib/prisma.js';
import { mapError } from './error-handler.js';

const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('raw message with SQL details', {
    code,
    clientVersion: 'test',
  });

describe('mapError', () => {
  it('passes AppErrors through unchanged', () => {
    expect(mapError(conflict('Slug taken', { field: 'slug' }))).toEqual({
      status: 409,
      code: 'CONFLICT',
      message: 'Slug taken',
      details: { field: 'slug' },
    });
    expect(mapError(notFound('Task'))).toMatchObject({ status: 404, message: 'Task not found.' });
  });

  it('includes validation issues as details', () => {
    const issues = [{ path: 'body.title', message: 'Required' }];
    expect(mapError(new ValidationError(issues))).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      details: issues,
    });
  });

  it.each([
    ['entity.parse.failed', 400, 'BAD_REQUEST'],
    ['entity.too.large', 413, 'PAYLOAD_TOO_LARGE'],
    ['encoding.unsupported', 415, 'UNSUPPORTED_MEDIA_TYPE'],
  ])('maps body-parser error %s to %i', (type, status, code) => {
    expect(mapError({ type, status: 400 })).toMatchObject({ status, code });
  });

  it.each([
    ['P2002', 409, 'CONFLICT'],
    ['P2003', 400, 'BAD_REQUEST'],
    ['P2025', 404, 'NOT_FOUND'],
  ])('maps Prisma %s to %i without leaking the raw message', (prismaCode, status, code) => {
    const mapped = mapError(prismaError(prismaCode));
    expect(mapped).toMatchObject({ status, code });
    expect(mapped.message).not.toContain('SQL');
  });

  it('turns unknown errors into a generic 500', () => {
    for (const err of [
      new Error('ECONNREFUSED 10.0.0.5:5432'),
      prismaError('P1001'),
      'boom',
      null,
    ]) {
      expect(mapError(err)).toEqual({
        status: 500,
        code: 'INTERNAL_ERROR',
        message: 'Something went wrong. Please try again.',
      });
    }
  });

  it('never exposes the message of a plain AppError subclass misuse', () => {
    // Only AppError instances keep their message; an object that merely looks
    // like one does not.
    const lookalike = { status: 400, code: 'BAD_REQUEST', message: 'internal detail' };
    expect(mapError(lookalike).status).toBe(500);
    expect(mapError(new AppError(418, 'BAD_REQUEST', 'short and stout')).status).toBe(418);
  });
});
