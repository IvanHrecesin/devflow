import { createPrismaClient, type PrismaClient } from '../../src/lib/prisma.js';
import { resolveTestDatabaseUrl } from './test-database-url.js';

let client: PrismaClient | undefined;

export function getTestPrisma(): PrismaClient {
  client ??= createPrismaClient(resolveTestDatabaseUrl());
  return client;
}

export async function disconnectTestPrisma(): Promise<void> {
  await client?.$disconnect();
  client = undefined;
}

/**
 * Empties every application table.
 *
 * Every row hangs off a Workspace or a User through ON DELETE CASCADE, so two
 * DELETEs clear the database — ~20x faster than TRUNCATE on Docker Desktop,
 * where TRUNCATE's file operations cost ~200 ms per call. If a future table is
 * not reachable from either, `countRowsInAllTables` (asserted in
 * schema.test.ts) catches it.
 */
export async function resetDatabase(prisma: PrismaClient = getTestPrisma()): Promise<void> {
  await prisma.$transaction([prisma.workspace.deleteMany(), prisma.user.deleteMany()]);
}

/** Row counts for every application table, for verifying resets. */
export async function countRowsInAllTables(
  prisma: PrismaClient = getTestPrisma(),
): Promise<Record<string, number>> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
    ORDER BY tablename
  `;
  const union = tables
    .map((t) => {
      const name = t.tablename.replaceAll('"', '""');
      return `SELECT '${name.replaceAll("'", "''")}' AS table, count(*)::int AS rows FROM "public"."${name}"`;
    })
    .join(' UNION ALL ');
  const rows = await prisma.$queryRawUnsafe<{ table: string; rows: number }[]>(union);
  return Object.fromEntries(rows.map((r) => [r.table, r.rows]));
}
