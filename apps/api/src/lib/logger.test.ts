import { describe, expect, it } from 'vitest';
import { createLogger } from './logger.js';

function capture() {
  const lines: string[] = [];
  const logger = createLogger(
    { NODE_ENV: 'test', LOG_LEVEL: 'info' },
    { write: (line: string) => void lines.push(line) },
  );
  return { logger, output: () => lines.join('') };
}

describe('logger redaction', () => {
  it('redacts credentials in request and response headers', () => {
    const { logger, output } = capture();
    logger.info({
      req: { headers: { authorization: 'Bearer eyJsecret', cookie: 'refresh=r3fr3sh' } },
      res: { headers: { 'set-cookie': 'refresh=n3w; HttpOnly' } },
    });
    expect(output()).not.toMatch(/eyJsecret|r3fr3sh|n3w/);
    expect(output()).toContain('[redacted]');
  });

  it('redacts password and token fields one level deep', () => {
    const { logger, output } = capture();
    logger.info({
      body: { email: 'a@b.c', password: 'hunter2', newPassword: 'hunter3' },
      session: { refreshToken: 'tok-1', accessToken: 'tok-2', token: 'tok-3' },
    });
    expect(output()).not.toMatch(/hunter2|hunter3|tok-1|tok-2|tok-3/);
    expect(output()).toContain('a@b.c');
  });
});
