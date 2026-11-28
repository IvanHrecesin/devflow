import type { RequestHandler } from 'express';
import { AppError } from '../lib/errors.js';

const METHODS_WITH_BODY = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Rejects request bodies that are not JSON with 415.
 *
 * Besides giving clear errors, this closes a CSRF vector: a cross-site HTML
 * form can only send urlencoded, multipart or text/plain bodies without a
 * CORS preflight, and those are refused here before reaching any route.
 * The attachment upload route is exempted in app.ts; it is authenticated by
 * a bearer token, which a cross-site form cannot attach.
 */
export const requireJsonBody: RequestHandler = (req, _res, next) => {
  const hasBody =
    req.headers['transfer-encoding'] !== undefined ||
    Number(req.headers['content-length'] ?? 0) > 0;
  if (METHODS_WITH_BODY.has(req.method) && hasBody && !req.is('application/json')) {
    next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Request body must be application/json.'));
    return;
  }
  next();
};
