# DevFlow

A project management SaaS for teams: workspaces, projects, Kanban boards, comments, notifications and dashboards.

> **Status: early development.** Milestones 1–3 (scaffold, database, API foundation) are done. The sections below describe only what works today and are updated as each milestone lands.

## Tech stack

| Layer    | Choice                                             |
| -------- | -------------------------------------------------- |
| Web      | React 19, TypeScript, Vite, Tailwind CSS v4        |
| API      | Node.js, Express 5, TypeScript, Zod                |
| Database | PostgreSQL 18, Prisma 7 (pg driver adapter)        |
| Tooling  | pnpm workspaces, ESLint (typed), Prettier, Vitest  |
| Local    | Docker Compose: Postgres + Mailpit (email catcher) |

## Repository layout

```
apps/
  api/        Express API
    prisma/   schema, migrations, demo seed
    src/
      app.ts      Express app factory (middleware order, routers)
      server.ts   process entry: env, logger, db, listen, shutdown
      config/     Zod-validated environment
      lib/        errors, validation, pagination, logger, db client, passwords
      middleware/ error handler, JSON-only bodies
      modules/    one folder per feature (routes → service → Prisma)
    test/     integration tests (Supertest + devflow_test database)
  web/        React single-page app
packages/
  shared/     Enums, Zod schemas and API types used by both apps
docker/       Container init scripts
```

`@devflow/shared` is consumed straight from its TypeScript source during development (via the `development` export condition) and from its compiled `dist/` in production builds.

## Prerequisites

- Node.js 22.12 or newer (Node 26 LTS recommended)
- pnpm 10+ (`npm install -g pnpm`)
- Docker Desktop (or Docker Engine with Compose v2)

## Getting started

```bash
pnpm install
cp .env.example .env          # then set JWT_ACCESS_SECRET to a random value
pnpm services:up              # Postgres + Mailpit, waits until healthy
pnpm db:deploy                # apply migrations
pnpm db:seed                  # load the demo workspace
pnpm dev                      # API on :4000, web on :5173
```

`pnpm install` also generates the Prisma client (`apps/api/src/generated/`, git-ignored). If it is ever missing, run `pnpm db:generate`.

### Demo accounts

The seed creates two workspaces. Every demo account uses the password **`devflow-demo`** (development only; the seed refuses to run with `NODE_ENV=production`).

| Email                | Role in **Acme Product** | Notes                                 |
| -------------------- | ------------------------ | ------------------------------------- |
| `ava@devflow.dev`    | Owner                    | Start here                            |
| `marcus@devflow.dev` | Admin                    |                                       |
| `priya@devflow.dev`  | Member                   |                                       |
| `sofia@devflow.dev`  | Member                   |                                       |
| `leo@devflow.dev`    | Member                   | Also sole owner of **Northwind Labs** |

Northwind Labs is invisible to everyone except Leo, which makes it handy for checking workspace isolation. Due dates are relative to the day you seed, so there is always overdue and upcoming work. Re-running the seed replaces the demo data and leaves everything else alone.

Open http://localhost:5173. The page shows whether the web app can reach the API through the Vite dev proxy.

Mailpit (captured emails) is at http://localhost:8025.

### Ports

| Service  | Default     | Override                                          |
| -------- | ----------- | ------------------------------------------------- |
| Web      | 5173        | `pnpm --filter @devflow/web exec vite --port <n>` |
| API      | 4000        | `API_PORT` (and `VITE_API_PROXY_TARGET` for web)  |
| Postgres | 5433        | `POSTGRES_PORT` (update `DATABASE_URL` to match)  |
| Mailpit  | 1025 / 8025 | `SMTP_PORT` / `MAILPIT_UI_PORT`                   |

Postgres uses 5433 on the host so it does not collide with a locally installed Postgres on 5432. All Docker ports bind to `127.0.0.1` only.

## Scripts

| Command                 | What it does                                              |
| ----------------------- | --------------------------------------------------------- |
| `pnpm dev`              | Runs API and web in watch mode                            |
| `pnpm build`            | Production build of every package                         |
| `pnpm typecheck`        | `tsc --noEmit` in every package                           |
| `pnpm lint`             | ESLint with type-aware rules                              |
| `pnpm format`           | Prettier write (`format:check` to verify)                 |
| `pnpm test`             | Unit + integration tests (needs Postgres)                 |
| `pnpm test:integration` | Integration tests only (`devflow_test`)                   |
| `pnpm services:up`      | Start Docker services                                     |
| `pnpm services:down`    | Stop Docker services (data volume is kept)                |
| `pnpm db:migrate`       | Create + apply a migration after editing the schema (dev) |
| `pnpm db:deploy`        | Apply pending migrations (all environments)               |
| `pnpm db:seed`          | Load demo data                                            |
| `pnpm db:reset`         | Drop dev data, re-apply migrations, re-seed               |
| `pnpm db:studio`        | Browse the database in Prisma Studio                      |

## Database

- **Schema:** [apps/api/prisma/schema.prisma](apps/api/prisma/schema.prisma). Ids are time-ordered UUIDv7. Every workspace-owned row carries `workspaceId` so queries can always be scoped to one workspace.
- **Migrations** live in `apps/api/prisma/migrations` and are the only way the schema changes. Use `db:migrate` in development and `db:deploy` everywhere else; `prisma db push` is not used.
- **Hand-written SQL in migrations.** Prisma cannot express two things we rely on, so they are added to the migration SQL and covered by tests:
  - `Task.position` uses `COLLATE "C"`. Positions are [fractional-index](https://www.npmjs.com/package/fractional-indexing) keys, which must sort by byte value; locale collations on glibc/ICU servers would misorder them.
  - `CHECK` constraints for lower-cased emails, project key format, label colours, non-negative estimates and ordered project dates.

  When creating a later migration, run `prisma migrate dev --create-only`, review the SQL, then apply it.

- **Integration tests** run against `devflow_test` (created by the Compose init script). They apply migrations once, truncate tables between tests, and refuse to run against any database whose name does not end in `_test`.

## API conventions

All endpoints live under `/api`. The app is assembled in [apps/api/src/app.ts](apps/api/src/app.ts) (no port binding, so tests drive it with Supertest) and started by `server.ts`, which also handles graceful shutdown.

- **Errors** always have the same shape, with a stable machine-readable `code` (see `ERROR_CODES` in `@devflow/shared`):
  ```json
  {
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "…",
      "details": [{ "path": "body.title", "message": "…" }],
      "requestId": "…"
    }
  }
  ```
  Only deliberate `AppError`s and known library errors (malformed JSON, oversized body, Prisma unique/foreign-key/not-found) keep their message. Anything else becomes a generic `500 INTERNAL_ERROR`; the stack trace goes to the server log only.
- **Validation:** handlers call `validateRequest(req, { params, query, body })` with Zod schemas and receive parsed, typed values. Unknown body keys are stripped. All problems are reported in one response.
- **Pagination:** list endpoints take `?cursor=<id>&limit=<1-100>` (default 25) and return `{ items, nextCursor }`.
- **Request ids:** every response has an `X-Request-Id` header (a well-formed upstream id is reused), also included in error bodies and logs.
- **Security:** Helmet headers, `Cache-Control: no-store`, CORS limited to `WEB_ORIGIN` with credentials, 100 kB JSON body limit, and non-JSON request bodies are rejected with 415 (which also blocks form-based CSRF). Authorization headers, cookies, passwords and tokens are redacted from logs.
- **Health:** `GET /api/health` returns 200 when the database answers and 503 otherwise.

## Environment

All variables are documented in [.env.example](.env.example). The API validates them with Zod on startup and exits with a list of invalid variable names (never their values). A placeholder `JWT_ACCESS_SECRET` is rejected when `NODE_ENV=production`.

## Roadmap

1. ~~Monorepo scaffold, linting, env validation, Docker Compose~~
2. ~~Prisma schema, migrations, seed data~~
3. ~~API foundation: app factory, errors, validation, test harness~~
4. Authentication
5. Workspaces, members, invitations, roles
6. Projects, tasks, labels, ordering, search/filters
7. Comments, notifications, real-time, attachments
8. Dashboard endpoints
9. Web app shell and auth
10. Projects and Kanban board
11. Comments, notifications, search, dashboard UI
12. End-to-end tests, Dockerfiles, full `docker compose up`
