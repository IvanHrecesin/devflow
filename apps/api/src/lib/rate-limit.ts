import type { RequestHandler } from 'express';
import { rateLimit, type Options } from 'express-rate-limit';
import { AppError } from './errors.js';

const tooMany = () =>
  new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please wait a few minutes and try again.');

/**
 * A rate limiter that reports through the standard error envelope.
 *
 * Counters live in process memory, which is correct for a single API
 * instance. When running several instances, pass a shared `store` (e.g.
 * rate-limit-redis) so limits apply across all of them. Keys default to the
 * client IP (IPv6 grouped by /56), which relies on TRUST_PROXY_HOPS being
 * right behind a proxy. Create limiters per app instance so tests stay isolated.
 */
export function createLimiter(options: Partial<Options>): RequestHandler {
  return rateLimit({
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(tooMany()),
    ...options,
  });
}

export const MINUTE_MS = 60 * 1000;
