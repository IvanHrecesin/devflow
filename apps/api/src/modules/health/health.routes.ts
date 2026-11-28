import type { HealthResponse } from '@devflow/shared';
import { Router } from 'express';
import type { PrismaClient } from '../../lib/prisma.js';

const DB_CHECK_TIMEOUT_MS = 2_000;

async function checkDatabase(prisma: PrismaClient): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('Database health check timed out')),
      DB_CHECK_TIMEOUT_MS,
    );
  });
  try {
    await Promise.race([prisma.$queryRaw`SELECT 1`, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Liveness + readiness in one: 200 when the database answers, 503 otherwise,
 * so container orchestrators and load balancers can route around a bad node.
 */
export function healthRouter(prisma: PrismaClient): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    let database: HealthResponse['database'] = 'ok';
    try {
      await checkDatabase(prisma);
    } catch (err) {
      req.log.warn({ err }, 'Database health check failed');
      database = 'unavailable';
    }
    const body: HealthResponse = {
      status: database === 'ok' ? 'ok' : 'degraded',
      database,
      uptimeSeconds: Math.round(process.uptime()),
    };
    res.status(database === 'ok' ? 200 : 503).json(body);
  });

  return router;
}
