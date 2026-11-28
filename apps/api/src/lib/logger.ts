import { pino, type DestinationStream, type Logger, type LoggerOptions } from 'pino';
import type { Env } from '../config/env.js';

export type { Logger };

/** Paths that must never reach the logs. */
const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.newPassword',
  '*.currentPassword',
  '*.token',
  '*.refreshToken',
  '*.accessToken',
];

/**
 * @param destination Optional stream (used by tests to capture output).
 *   When given, pretty-printing is skipped and the level is not silenced.
 */
export function createLogger(
  env: Pick<Env, 'NODE_ENV' | 'LOG_LEVEL'>,
  destination?: DestinationStream,
): Logger {
  const options: LoggerOptions = {
    level: env.NODE_ENV === 'test' && !destination ? 'silent' : env.LOG_LEVEL,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    base: { service: 'devflow-api' },
  };
  if (destination) return pino(options, destination);
  if (env.NODE_ENV === 'development') {
    // pino-pretty is a dev dependency; it is never loaded in production.
    options.transport = {
      target: 'pino-pretty',
      options: { translateTime: 'HH:MM:ss.l', ignore: 'pid,hostname,service' },
    };
  }
  return pino(options);
}
