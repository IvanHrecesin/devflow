import type { ErrorCode, ValidationIssue } from '@devflow/shared';

/**
 * An error that is safe to show to the client. Anything thrown that is not an
 * AppError (or a known library error mapped by the error handler) becomes a
 * generic 500 with no details.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class ValidationError extends AppError {
  constructor(public readonly issues: ValidationIssue[]) {
    super(400, 'VALIDATION_ERROR', 'The request contains invalid data.', issues);
    this.name = 'ValidationError';
  }
}

export const badRequest = (message = 'Bad request.', details?: unknown) =>
  new AppError(400, 'BAD_REQUEST', message, details);

export const unauthorized = (message = 'Authentication required.') =>
  new AppError(401, 'UNAUTHORIZED', message);

export const forbidden = (message = 'You do not have permission to do that.') =>
  new AppError(403, 'FORBIDDEN', message);

/**
 * Also used for resources the caller is not allowed to see, so that the
 * existence of other workspaces' data is never revealed.
 */
export const notFound = (resource = 'Resource') =>
  new AppError(404, 'NOT_FOUND', `${resource} not found.`);

export const conflict = (message: string, details?: unknown) =>
  new AppError(409, 'CONFLICT', message, details);
