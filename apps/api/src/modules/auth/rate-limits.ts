import { createLimiter, MINUTE_MS as MINUTE } from '../../lib/rate-limit.js';

function bodyEmail(body: unknown): string {
  const email = (body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' ? email.trim().toLowerCase().slice(0, 254) : '';
}

/** Limits for the auth endpoints (see README for the table). */
export function createAuthRateLimits() {
  return {
    /** Every auth endpoint, per IP: a coarse ceiling against floods. */
    general: createLimiter({ identifier: 'auth', windowMs: 15 * MINUTE, limit: 100 }),
    /** Failed sign-ins per IP; successful ones do not count. */
    login: createLimiter({
      identifier: 'login',
      windowMs: 15 * MINUTE,
      limit: 10,
      skipSuccessfulRequests: true,
    }),
    register: createLimiter({ identifier: 'register', windowMs: 60 * MINUTE, limit: 10 }),
    /** Reset emails per IP, then per address so one inbox cannot be flooded. */
    passwordResetPerIp: createLimiter({ identifier: 'reset-ip', windowMs: 15 * MINUTE, limit: 5 }),
    passwordResetPerEmail: createLimiter({
      identifier: 'reset-email',
      windowMs: 60 * MINUTE,
      limit: 3,
      keyGenerator: (req) => `email:${bodyEmail(req.body)}`,
    }),
    passwordResetConfirm: createLimiter({
      identifier: 'reset-confirm',
      windowMs: 15 * MINUTE,
      limit: 10,
    }),
  };
}
