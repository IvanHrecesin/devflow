import type { Request, RequestHandler } from 'express';
import { unauthorized } from '../../lib/errors.js';
import type { AuthContext, AuthService } from './auth.service.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Express's own augmentation point
  namespace Express {
    interface Request {
      /** Set by requireAuth. Use `getAuth(req)` in handlers. */
      auth?: AuthContext;
    }
  }
}

const BEARER = /^Bearer ([A-Za-z0-9_.-]+)$/;

/** Rejects the request with 401 unless it carries a valid, live access token. */
export function requireAuth(auth: AuthService): RequestHandler {
  return async (req, _res, next) => {
    const match = BEARER.exec(req.headers.authorization ?? '');
    if (!match?.[1]) throw unauthorized();
    const context = await auth.authenticate(match[1]);
    if (!context) throw unauthorized('Your session has expired. Please sign in again.');
    req.auth = context;
    next();
  };
}

/** The authenticated caller; only valid behind requireAuth. */
export function getAuth(req: Request): AuthContext {
  if (!req.auth) throw new Error('getAuth() called on a route without requireAuth');
  return req.auth;
}
