import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { EXTERNAL_BASE_URL, e2eDatabaseUrl, apiServerEnv } from './env';

const apiDir = fileURLToPath(new URL('../apps/api', import.meta.url));

/** Creates devflow_e2e if this Postgres volume predates it. */
async function ensureDatabase(url: string) {
  const target = new URL(url);
  const name = target.pathname.slice(1);
  const admin = new URL(url);
  admin.pathname = '/postgres';
  admin.search = '';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (exists.rowCount === 0) await client.query(`CREATE DATABASE "${name.replaceAll('"', '')}"`);
  } finally {
    await client.end();
  }
}

/**
 * Removes everything earlier runs created. Every row hangs off a workspace or
 * a user (cascading deletes), as in the API's integration-test reset. Only
 * ever runs against a database whose name ends in _e2e (see env.ts).
 */
async function clearData(url: string) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM "Workspace"');
    await client.query('DELETE FROM "User"');
    await client.query('COMMIT');
  } finally {
    await client.end();
  }
}

/**
 * A known database for every run: apply migrations (non-destructive), clear
 * the previous run's data, then load the demo data (ava, priya, leo… with
 * password devflow-demo).
 */
export default async function globalSetup() {
  if (EXTERNAL_BASE_URL) return; // testing a running deployment as it is
  const url = e2eDatabaseUrl();
  await ensureDatabase(url);
  const env = { ...apiServerEnv(), PRISMA_HIDE_UPDATE_MESSAGE: '1' };
  const run = (args: string[]) => {
    try {
      // Fixed arguments only (no user input), so a plain command string is safe.
      execSync(`pnpm ${args.join(' ')}`, { cwd: apiDir, env, stdio: 'pipe' });
    } catch (error) {
      const { stdout, stderr } = error as { stdout?: Buffer; stderr?: Buffer };
      throw new Error(
        `e2e setup failed: pnpm ${args.join(' ')}
${String(stderr ?? '')}
${String(stdout ?? '')}`,
        { cause: error },
      );
    }
  };
  run(['exec', 'prisma', 'migrate', 'deploy']);
  await clearData(url);
  run(['exec', 'tsx', '--conditions=development', 'prisma/seed.ts']);
}
