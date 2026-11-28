import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Load the monorepo root .env for CLI commands (migrate, seed, studio).
// Real environment variables take precedence.
const rootEnv = new URL('../../.env', import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx --conditions=development prisma/seed.ts',
  },
  datasource: {
    // `prisma generate` needs no connection, so an empty URL is acceptable there;
    // commands that do connect fail with a clear error if DATABASE_URL is unset.
    url: process.env.DATABASE_URL ?? '',
  },
});
