import type { RequestHandler } from 'express';
import { forbidden } from '../lib/errors.js';

/**
 * Defence in depth for endpoints authenticated by cookie (refresh, logout).
 * SameSite=Strict and the JSON-only body rule already stop cross-site
 * requests; this additionally requires the browser-set Origin header to be
 * the web app's. Browsers always send Origin on POST, so legitimate calls
 * pass; non-browser clients must send it explicitly.
 */
export function requireTrustedOrigin(webOrigin: string): RequestHandler {
  const allowed = new URL(webOrigin).origin;
  return (req, _res, next) => {
    if (req.headers.origin !== allowed) {
      throw forbidden('Request origin is not allowed.');
    }
    next();
  };
}
