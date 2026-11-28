# DevFlow

A project management SaaS for teams: workspaces, projects, Kanban boards, comments, notifications and dashboards.

> **Status: early development.** Milestone 1 (monorepo scaffold) is done. The sections below describe only what works today and are updated as each milestone lands.

## Tech stack

| Layer    | Choice                                             |
| -------- | -------------------------------------------------- |
| Web      | React 19, TypeScript, Vite, Tailwind CSS v4        |
| API      | Node.js, Express 5, TypeScript, Zod                |
| Database | PostgreSQL 18, Prisma (from milestone 2)           |
| Tooling  | pnpm workspaces, ESLint (typed), Prettier, Vitest  |
| Local    | Docker Compose: Postgres + Mailpit (email catcher) |

## Repository layout

```
apps/
  api/        Express API (src/config = Zod-validated environment)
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
pnpm dev                      # API on :4000, web on :5173
```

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

| Command              | What it does                               |
| -------------------- | ------------------------------------------ |
| `pnpm dev`           | Runs API and web in watch mode             |
| `pnpm build`         | Production build of every package          |
| `pnpm typecheck`     | `tsc --noEmit` in every package            |
| `pnpm lint`          | ESLint with type-aware rules               |
| `pnpm format`        | Prettier write (`format:check` to verify)  |
| `pnpm test`          | Unit tests (Vitest)                        |
| `pnpm services:up`   | Start Docker services                      |
| `pnpm services:down` | Stop Docker services (data volume is kept) |

## Environment

All variables are documented in [.env.example](.env.example). The API validates them with Zod on startup and exits with a list of invalid variable names (never their values). A placeholder `JWT_ACCESS_SECRET` is rejected when `NODE_ENV=production`.

## Roadmap

1. ~~Monorepo scaffold, linting, env validation, Docker Compose~~
2. Prisma schema, migrations, seed data
3. API foundation: app factory, errors, validation, test harness
4. Authentication
5. Workspaces, members, invitations, roles
6. Projects, tasks, labels, ordering, search/filters
7. Comments, notifications, real-time, attachments
8. Dashboard endpoints
9. Web app shell and auth
10. Projects and Kanban board
11. Comments, notifications, search, dashboard UI
12. End-to-end tests, Dockerfiles, full `docker compose up`
