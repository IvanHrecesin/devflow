import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../src/lib/logger.js';
import type { PrismaClient } from '../../src/lib/prisma.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createRealtimeHub } from '../../src/realtime/hub.js';
import { createTestEnv } from '../helpers/app.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import { MemoryMailer } from '../helpers/mailer.js';

const prisma = getTestPrisma();
const env = createTestEnv();

function serviceWith(client: PrismaClient) {
  return createAuthService({
    prisma: client,
    env,
    mailer: new MemoryMailer(),
    logger: createLogger(env),
    realtime: createRealtimeHub(),
  });
}

/**
 * A client whose first `session.findUnique` result is held back until
 * `release()` is called. That freezes one refresh right after it has read the
 * session, so a second refresh can complete in between: the exact
 * interleaving that two browser tabs refreshing at once can produce.
 */
function pausedOnFirstSessionRead(client: PrismaClient) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let reads = 0;

  const session = new Proxy(client.session, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (prop !== 'findUnique' || typeof value !== 'function') return value;
      return async (...args: unknown[]) => {
        const result: unknown = await (value as (...a: unknown[]) => Promise<unknown>).apply(
          target,
          args,
        );
        if (++reads === 1) await gate;
        return result;
      };
    },
  });
  const gated = new Proxy(client, {
    get(target, prop, receiver) {
      if (prop === 'session') return session;
      const value: unknown = Reflect.get(target, prop, receiver);
      return value;
    },
  });
  return { client: gated, release };
}

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await disconnectTestPrisma();
});

describe('concurrent refresh', () => {
  it('lets only one of two overlapping refreshes rotate the token', async () => {
    const { refreshToken } = await serviceWith(prisma).register(
      { name: 'Ada', email: 'ada@example.com', password: 'correct horse battery' },
      {},
    );

    const { client, release } = pausedOnFirstSessionRead(prisma);
    const service = serviceWith(client);

    const slow = service.refresh(refreshToken, {}); // reads the session, then waits
    const fast = await service.refresh(refreshToken, {}); // completes the rotation
    release();

    await expect(slow).rejects.toMatchObject({ status: 401 });
    expect(fast.refreshToken).not.toBe(refreshToken);
    expect(await prisma.session.count({ where: { revokedAt: null } })).toBe(1);
    // The loser's half-created session was rolled back with its transaction.
    expect(await prisma.session.count()).toBe(2);
  });
});
