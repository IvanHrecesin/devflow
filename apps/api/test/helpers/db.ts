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

/** Empties every application table (keeps the migrations table). */
export async function resetDatabase(prisma: PrismaClient = getTestPrisma()): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"public"."${t.tablename.replaceAll('"', '""')}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}
