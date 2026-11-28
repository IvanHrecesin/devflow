import type { ApiErrorBody, ErrorCode } from '@devflow/shared';
import type { ErrorRequestHandler, Request, RequestHandler } from 'express';
import { AppError } from '../lib/errors.js';
import { Prisma } from '../lib/prisma.js';

interface MappedError {
  status: number;
  code: ErrorCode;
  message: string;
  details?: unknown;
}

const INTERNAL: MappedError = {
  status: 500,
  code: 'INTERNAL_ERROR',
  message: 'Something went wrong. Please try again.',
};

/** Errors raised by express.json() (body-parser) carry a `type` field. */
function isBodyParserError(err: unknown): err is { type: string; status: number } {
  return typeof err === 'object' && err !== null && 'type' in err && 'status' in err;
}

/**
 * Translates any thrown value into a client-safe error. Only AppErrors and
 * explicitly recognised library errors keep their message; everything else
 * becomes a generic 500 so internals (SQL, stack traces, file paths) never leak.
 */
export function mapError(err: unknown): MappedError {
  if (err instanceof AppError) {
    return { status: err.status, code: err.code, message: err.message, details: err.details };
  }

  if (isBodyParserError(err)) {
    switch (err.type) {
      case 'entity.parse.failed':
        return { status: 400, code: 'BAD_REQUEST', message: 'Request body is not valid JSON.' };
      case 'entity.too.large':
        return { status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' };
      case 'encoding.unsupported':
      case 'charset.unsupported':
        return {
          status: 415,
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: 'Unsupported request encoding.',
        };
    }
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    switch (err.code) {
      case 'P2002':
        return {
          status: 409,
          code: 'CONFLICT',
          message: 'A record with these values already exists.',
        };
      case 'P2003':
        return { status: 400, code: 'BAD_REQUEST', message: 'A referenced record does not exist.' };
      case 'P2025':
        return { status: 404, code: 'NOT_FOUND', message: 'Resource not found.' };
    }
  }

  return INTERNAL;
}

/** pino-http types ids as string | number | object; ours are always strings. */
function requestIdOf(req: Request): { requestId?: string } {
  return typeof req.id === 'string' || typeof req.id === 'number'
    ? { requestId: String(req.id) }
    : {};
}

export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    // Response already started (e.g. a stream failed); let Express close the connection.
    next(err);
    return;
  }

  const mapped = mapError(err);
  if (mapped.status >= 500) {
    req.log.error({ err }, 'Unhandled error');
  } else {
    req.log.info({ code: mapped.code, status: mapped.status }, mapped.message);
  }

  const body: ApiErrorBody = {
    error: {
      code: mapped.code,
      message: mapped.message,
      ...(mapped.details === undefined ? {} : { details: mapped.details }),
      ...requestIdOf(req),
    },
  };
  res.status(mapped.status).json(body);
};

export const notFoundHandler: RequestHandler = (req, res) => {
  const body: ApiErrorBody = {
    error: {
      code: 'NOT_FOUND',
      message: `No route for ${req.method} ${req.path}.`,
      ...requestIdOf(req),
    },
  };
  res.status(404).json(body);
};
