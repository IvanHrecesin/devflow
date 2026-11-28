import { describe, expect, it } from 'vitest';
import { EnvValidationError, parseEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgresql://devflow:devflow@localhost:5433/devflow',
  WEB_ORIGIN: 'http://localhost:5173',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
};

describe('parseEnv', () => {
  it('applies defaults for optional values', () => {
    const env = parseEnv(valid);
    expect(env.NODE_ENV).toBe('development');
    expect(env.API_PORT).toBe(4000);
    expect(env.ACCESS_TOKEN_TTL_SECONDS).toBe(900);
  });

  it('coerces numeric strings', () => {
    expect(parseEnv({ ...valid, API_PORT: '8080' }).API_PORT).toBe(8080);
  });

  it('rejects a missing database url and a short secret', () => {
    const parse = () => parseEnv({ WEB_ORIGIN: valid.WEB_ORIGIN, JWT_ACCESS_SECRET: 'short' });
    expect(parse).toThrow(EnvValidationError);
    expect(parse).toThrow(/DATABASE_URL/);
    expect(parse).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('rejects a non-postgres database url', () => {
    expect(() => parseEnv({ ...valid, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('rejects the placeholder secret in production', () => {
    expect(() =>
      parseEnv({
        ...valid,
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: 'change-me-to-a-long-random-string-of-64-chars',
      }),
    ).toThrow(/placeholder secret/);
  });

  it('never includes secret values in error messages', () => {
    const secret = 'change-me-super-secret-value-that-is-long-enough';
    let message = '';
    try {
      parseEnv({ ...valid, NODE_ENV: 'production', JWT_ACCESS_SECRET: secret });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/JWT_ACCESS_SECRET/);
    expect(message).not.toContain(secret);
  });
});
