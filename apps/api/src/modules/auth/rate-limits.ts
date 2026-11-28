import type { RequestHandler } from 'express';
import { rateLimit, type Options } from 'express-rate-limit';
import { AppError } from '../../lib/errors.js';

const MINUTE = 60 * 1000;

const tooMany = () =>
  new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please wait a few minutes and try again.');

/**
 * Counters live in process memory, which is correct for a single API
 * instance. When running several instances, pass a shared store (e.g.
 * rate-limit-redis) so limits apply across all of them.
 */
function limiter(options: Partial<Options>): RequestHandler {
  return rateLimit({
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(tooMany()),
    ...options,
  });
}

function bodyEmail(body: unknown): string {
  const email = (body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : '';
}

/**
 * Fresh counters per app instance, so tests are isolated from each other.
 * Keys default to the client IP (IPv6 grouped by /56), which depends on the
 * TRUST_PROXY_HOPS setting being correct behind a proxy.
 */
export function createAuthRateLimits() {
  return {
    /** Every auth endpoint, per IP: a coarse ceiling against floods. */
    general: limiter({ identifier: 'auth', windowMs: 15 * MINUTE, limit: 100 }),
    /** Failed sign-ins per IP; successful ones do not count. */
    login: limiter({
      identifier: 'login',
      windowMs: 15 * MINUTE,
      limit: 10,
      skipSuccessfulRequests: true,
    }),
    register: limiter({ identifier: 'register', windowMs: 60 * MINUTE, limit: 10 }),
    /** Reset emails per IP, then per address so one inbox cannot be flooded. */
    passwordResetPerIp: limiter({ identifier: 'reset-ip', windowMs: 15 * MINUTE, limit: 5 }),
    passwordResetPerEmail: limiter({
      identifier: 'reset-email',
      windowMs: 60 * MINUTE,
      limit: 3,
      keyGenerator: (req) => `email:${bodyEmail(req.body)}`,
    }),
    passwordResetConfirm: limiter({
      identifier: 'reset-confirm',
      windowMs: 15 * MINUTE,
      limit: 10,
    }),
  };
}
