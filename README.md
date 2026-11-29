# DevFlow

A project management SaaS for teams: workspaces, projects, Kanban boards, comments, notifications and dashboards.

Built with React, Express, PostgreSQL and Prisma: authentication with rotating refresh tokens, role-based workspaces, a real-time Kanban board with keyboard drag and drop, comments, attachments, notifications, search and a dashboard. Tested at three levels: unit, integration and end to end.

## Try it in one command

Needs Docker Desktop (or Docker Engine with Compose v2).

```bash
cp .env.example .env
# set JWT_ACCESS_SECRET in .env to a long random value, e.g. the output of:
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
docker compose up --build
```

Open **http://localhost:8080** and sign in as `ava@devflow.dev` / `devflow-demo` (more accounts are listed below). Emails such as invitations and password resets land in Mailpit at http://localhost:8025. Stop with `Ctrl+C`, or `docker compose down` (your data is kept in a volume).

The first start applies the migrations and loads the demo data. Later starts keep whatever you changed. To get the demo back, run `docker compose run --rm -e SEED_ONLY_IF_EMPTY=false migrate`.

## Tech stack

| Layer    | Choice                                            |
| -------- | ------------------------------------------------- |
| Web      | React 19, TypeScript, Vite, Tailwind CSS v4       |
| API      | Node.js, Express 5, TypeScript, Zod               |
| Database | PostgreSQL 18, Prisma 7 (pg driver adapter)       |
| Tooling  | pnpm workspaces, ESLint (typed), Prettier, Vitest |
| Testing  | Vitest, Supertest, Testing Library, Playwright    |
| Local    | Docker Compose: Postgres, Mailpit, API, nginx     |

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
    src/
      app/        routes, providers, query client
      features/   one folder per feature (auth, workspaces…): API hooks, pages, parts
      layouts/    app shell: sidebar, workspace switcher, user menu
      components/ shared UI (buttons, fields, dialog, menu…)
      lib/        API client and session, form hook, storage, query keys
      theme/      light / dark / system theme
packages/
  shared/     Enums, Zod schemas, API types and role rules used by both apps
e2e/          Playwright end-to-end tests
docker/       Container init scripts
```

Each app has its own `Dockerfile` (`apps/api`, `apps/web`); the web image is nginx serving the built app and proxying `/api` and `/socket.io` to the API on the same origin.

`@devflow/shared` is consumed straight from its TypeScript source during development (via the `development` export condition) and from its compiled `dist/` in production builds.

## Prerequisites

- Node.js 22.12 or newer (Node 26 LTS recommended)
- pnpm 10+ (`npm install -g pnpm`)
- Docker Desktop (or Docker Engine with Compose v2)

## Developing

```bash
pnpm install
cp .env.example .env          # then set JWT_ACCESS_SECRET to a random value
pnpm services:up              # only Postgres + Mailpit, waits until healthy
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

Open http://localhost:5173 and sign in as `ava@devflow.dev` / `devflow-demo` (or register a new account).

Mailpit (captured emails) is at http://localhost:8025.

### Ports

| Service      | Default     | Override                                          |
| ------------ | ----------- | ------------------------------------------------- |
| App (Docker) | 8080        | `WEB_PORT`                                        |
| Web          | 5173        | `pnpm --filter @devflow/web exec vite --port <n>` |
| API          | 4000        | `API_PORT` (and `VITE_API_PROXY_TARGET` for web)  |
| Postgres     | 5433        | `POSTGRES_PORT` (update `DATABASE_URL` to match)  |
| Mailpit      | 1025 / 8025 | `SMTP_PORT` / `MAILPIT_UI_PORT`                   |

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
| `pnpm test:e2e`         | Playwright end-to-end tests (needs `services:up`)         |
| `pnpm services:up`      | Start Postgres + Mailpit for development                  |
| `pnpm services:down`    | Stop them (data volume is kept)                           |
| `pnpm app:up`           | Build and start the whole app in Docker (port 8080)       |
| `pnpm app:down`         | Stop and remove the app containers (volumes are kept)     |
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

  `(projectId, status, position)` is unique, so two tasks can never share a slot in a board column.

  When creating a later migration, run `prisma migrate dev --create-only`, review the SQL, then apply it.

- **Integration tests** run against `devflow_test` (created by the Compose init script). They apply migrations once, clear tables between tests, and refuse to run against any database whose name does not end in `_test`.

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

## Authentication

| Endpoint                                | Auth           | Result                                               |
| --------------------------------------- | -------------- | ---------------------------------------------------- |
| `POST /api/auth/register`               | none           | 201, signs in (`{ user, accessToken, expiresIn }`)   |
| `POST /api/auth/login`                  | none           | 200, signs in                                        |
| `POST /api/auth/refresh`                | refresh cookie | 200, new access token; the refresh token is rotated  |
| `POST /api/auth/logout`                 | refresh cookie | 204, revokes the session and clears the cookie       |
| `GET /api/auth/me`                      | access token   | 200, `{ user }`                                      |
| `POST /api/auth/password-reset/request` | none           | 202 whether or not the account exists; emails a link |
| `POST /api/auth/password-reset/confirm` | none           | 204, sets the password and signs out every session   |

- **Two tokens.** The short-lived access token (JWT, HS256, 15 min) is returned in the body; the web app keeps it in memory and sends `Authorization: Bearer …`. The refresh token is an opaque random value in an `httpOnly`, `SameSite=Strict` cookie scoped to `/api/auth`, so page scripts cannot read it and no other endpoint receives it. It is `Secure` whenever `WEB_ORIGIN` is HTTPS (some browsers drop `Secure` cookies on `http://localhost`, so it is off locally).
- **Rotation and reuse detection.** Each refresh revokes the presented token and issues a new one in the same session family. Presenting an already-rotated token means it was copied, so the whole family is revoked and everyone holding it must sign in again. A replay within 10 seconds of rotation is treated as two tabs racing and only gets a 401.
- **Immediate sign-out.** Every authenticated request also checks that the token's session family is still live, so logout and password resets take effect at once rather than when the access token expires.
- **Storage.** Passwords use Argon2id. Refresh and reset tokens are stored only as SHA-256 hashes.
- **Password reset.** The token is single-use, valid for 30 minutes, and invalidates older links. It is placed in the URL fragment (`/reset-password#token=…`) so it never reaches server logs or `Referer` headers. The email is sent in the background, so response timing does not reveal whether an account exists. Locally it lands in Mailpit.
- **CSRF.** Cookie-authenticated endpoints (refresh, logout) additionally require the `Origin` header to equal `WEB_ORIGIN`, on top of `SameSite=Strict` and the JSON-only body rule.
- **Rate limits** (per client IP unless noted; 429 `RATE_LIMITED`):

  | Scope               | Limit                              |
  | ------------------- | ---------------------------------- |
  | All `/api/auth`     | 100 / 15 min                       |
  | Failed logins       | 10 / 15 min (successes are free)   |
  | Registration        | 10 / hour                          |
  | Reset requests      | 5 / 15 min, and 3 / hour per email |
  | Reset confirmations | 10 / 15 min                        |

  Counters are in memory, which is correct for one API instance. With several instances, plug a shared store such as Redis into `rate-limits.ts`. Behind a proxy, set `TRUST_PROXY_HOPS` so the real client IP is used.

- **Registration reveals whether an email is taken** (409). That is a deliberate usability trade-off; the registration rate limit keeps it from being used for bulk enumeration. Login and password reset do not reveal it.

## Workspaces, members and invitations

Every route below requires an access token. Routes under `/api/workspaces/:workspaceId` first load the caller's membership: **a non-member gets the same 404 as a workspace that does not exist**, so other tenants' ids cannot be probed. A member without the required role gets 403.

| Endpoint                                               | Who                    |
| ------------------------------------------------------ | ---------------------- |
| `GET /api/workspaces` (the caller's, with their role)  | anyone signed in       |
| `POST /api/workspaces` (caller becomes owner)          | anyone signed in       |
| `GET /api/workspaces/:id`                              | member                 |
| `PATCH /api/workspaces/:id` (name, slug)               | admin, owner           |
| `DELETE /api/workspaces/:id` (cascades)                | owner                  |
| `GET /api/workspaces/:id/members` (paginated)          | member                 |
| `PATCH /api/workspaces/:id/members/:userId` (role)     | see rules below        |
| `DELETE /api/workspaces/:id/members/:userId`           | see rules below        |
| `GET/POST /api/workspaces/:id/invitations`             | admin, owner           |
| `DELETE /api/workspaces/:id/invitations/:invitationId` | admin, owner           |
| `POST /api/invitations/preview` `{ token }`            | public                 |
| `POST /api/invitations/accept` `{ token }`             | the invited email only |

**Role rules** ([permissions.ts](apps/api/src/modules/workspaces/permissions.ts), unit-tested for every role pair):

- Owners manage everyone and can grant any role, including owner.
- Admins manage only members, and can grant member or admin, never owner.
- Members can view the workspace and leave it.
- Anyone may step down to a lower role or leave.
- A workspace always keeps at least one owner (409 otherwise). Role changes and removals lock the workspace row, so two concurrent demotions cannot both pass that check.
- Removing a member ends their access at once. Their project memberships, task assignments and notifications in that workspace are removed; comments and tasks they reported stay.

**Invitations** are emailed single-use links (`/invite#token=…`, 7 days). The token is stored hashed, and re-inviting an address replaces the earlier link. Accepting requires being signed in with the invited email, so a forwarded link cannot be used by someone else. Accepting records a `MEMBER_JOINED` activity and notifies the inviter. Tokens are sent in POST bodies, never in URLs, so they stay out of access logs.

**Switching workspaces** is client-side: the web app lists the caller's workspaces and sends the chosen id in each URL; the server re-checks membership on every request.

## Projects, tasks and labels

All routes live under `/api/workspaces/:workspaceId` and inherit the membership check above. Every lookup is scoped to the workspace in the URL, so an id from another workspace is a 404, and assignees, labels and project members must belong to the same workspace (400 otherwise).

| Endpoint                                                    | Who                                                       |
| ----------------------------------------------------------- | --------------------------------------------------------- |
| `GET /projects?archived=false\|true\|all` (paginated)       | member                                                    |
| `POST /projects` (`key` like `WEB`, fixed later)            | member (joins the project team)                           |
| `GET/PATCH /projects/:projectId`                            | read: member; edit: admin or the team                     |
| `POST /projects/:projectId/archive` / `unarchive`           | admin, owner                                              |
| `GET/POST /projects/:projectId/members`, `DELETE …/:userId` | read: member; change: admin or the team; anyone may leave |
| `GET /tasks` (search, filters, paginated)                   | member                                                    |
| `POST /tasks`, `GET/PATCH /tasks/:taskId`                   | member                                                    |
| `POST /tasks/:taskId/move`                                  | member                                                    |
| `DELETE /tasks/:taskId`                                     | the reporter, admin, owner                                |
| `GET/POST /labels`                                          | member                                                    |
| `PATCH/DELETE /labels/:labelId`                             | admin, owner                                              |
| `GET /activity?projectId=&taskId=` (newest first)           | member                                                    |

- **Visibility:** every workspace member can see every project and task; the project team marks who works on it.
- **Archived projects** are hidden from default lists and read-only. Task and project changes return 409 until the project is unarchived.
- **Task ids** such as `WEB-12` come from a per-project counter, incremented under a lock, so concurrent creates never collide.
- **Board order.** `position` is a [fractional-index](https://www.npmjs.com/package/fractional-indexing) key, so a move rewrites one row. `POST /tasks/:id/move` takes `{ status, afterTaskId? | beforeTaskId? }`: `afterTaskId: null` means the top of the column, and no anchor means the bottom.
  - Moves lock the project row. The server takes the anchor from the client and re-reads its neighbour on the other side, so two people dropping into the same gap from stale screens get distinct slots.
  - If the anchor has left the column, the response is 409 and the client should refetch.
  - Changing `status` through `PATCH` appends the task to the bottom of the new column.
  - When splitting a gap would make a key longer than 48 characters, the column is re-spaced inside the same transaction.
- **Search and filters** (`GET /tasks`):
  - **`q`:** matches the title or description (case-insensitive), or a key like `web-12`.
  - **`projectId`, `status`, `priority`, `labelId`:** accept comma lists or repeated parameters.
  - **`assignee`:** user ids plus `me` and `none`.
  - **Dates:** `dueFrom`/`dueTo` select a range; `overdue=true` means not done and due before today (UTC).
  - **`includeArchived`:** tasks of archived projects are hidden unless this is set.
  - **`sort`:** `newest` (default), `updated`, `due`, `priority`, or `position` (board order: pass `projectId` and `status` to read a column).
  - **Paging:** every sort ends with the id, so cursor paging never skips or repeats a task. Text search uses `ILIKE`; at large scale, add a `pg_trgm` index or a search engine.
- **Activity** records project and task creation, archiving, field changes (`{ changes: { field: { from, to } } }`, with descriptions recorded only as "changed"), status moves and deletions. A deleted task's history stays in the feed.
- **Notifications** are written for assignment, status changes and comments, never for your own actions (see below).
- **Labels** are capped at 100 per workspace, so their list is not paginated.

## Comments, notifications and attachments

| Endpoint                                                               | Who                        |
| ---------------------------------------------------------------------- | -------------------------- |
| `GET/POST /workspaces/:id/tasks/:taskId/comments` (oldest first)       | member                     |
| `PATCH …/comments/:commentId`                                          | the author                 |
| `DELETE …/comments/:commentId`                                         | the author, admin, owner   |
| `GET /workspaces/:id/tasks/:taskId/attachments`                        | member                     |
| `POST /workspaces/:id/tasks/:taskId/attachments` (multipart)           | member                     |
| `GET /workspaces/:id/attachments/:attachmentId/content`                | member                     |
| `DELETE /workspaces/:id/attachments/:attachmentId`                     | the uploader, admin, owner |
| `GET /api/notifications?workspaceId=&unread=` (newest first)           | the recipient              |
| `GET /api/notifications/unread-count?workspaceId=`                     | the recipient              |
| `POST /api/notifications/:id/read`, `POST /api/notifications/read-all` | the recipient              |

- **Comments** notify the task's assignee and reporter and appear in the activity feed with a short excerpt. Like tasks, they are read-only in archived projects.
- **Notifications** only ever match the caller's own rows. Leaving or being removed from a workspace deletes that workspace's notifications.
- **Attachments** are sent as `multipart/form-data` with a single `file` field (the only non-JSON route; it needs a bearer token, so a cross-site form cannot upload).
  - **Size:** the upload is streamed straight to storage and capped at `MAX_UPLOAD_BYTES` (default 10 MB). An oversized upload is cut off with 413 and nothing is kept. A task can hold up to 50 attachments.
  - **File names** are cleaned: directories, control characters and bidi overrides are removed.
  - **Types and serving:** a file is treated as an image only if its first bytes say PNG, JPEG, GIF or WebP. Only those images are served inline; everything else, including SVG and HTML, downloads as `application/octet-stream` with `Content-Disposition: attachment`, a sandboxing CSP and `nosniff`, so an upload can never run script on the API's origin.
  - **Downloads need the bearer token,** so the web app fetches them as blobs.
  - **Deleting** an attachment, its task or its workspace also deletes the stored bytes, after the database change commits.

### File storage

Attachment bytes go through one interface, `FileStorage` ([file-storage.ts](apps/api/src/storage/file-storage.ts)). Storage keys are `<workspaceId>/<random uuid>` and are never built from user input; the local driver also checks that every path stays inside its root.

- **Development:** `STORAGE_DRIVER=local` writes under `STORAGE_LOCAL_DIR` (default `./storage`, relative to `apps/api`, git-ignored). Writes go to a temporary file that is renamed when complete, so a failed upload leaves nothing behind.
- **Switching to object storage** (S3, R2, GCS, MinIO):
  1. Implement `FileStorage` with the provider's SDK: `put` streams a multipart upload (for S3, `@aws-sdk/lib-storage`'s `Upload`), `get` returns the object's body stream, `delete` deletes the object, and `deletePrefix` lists `<prefix>/` and deletes in batches.
  2. Add the driver to `STORAGE_DRIVER` and its settings (bucket, region, credentials) to the env schema.
  3. Construct it in `server.ts`. No route or service changes; they only see `FileStorage`.
  4. Keep the bucket private: downloads stay behind the API's permission checks. Pre-signed URLs would be an optimisation for large files.

## Dashboard

`GET /api/workspaces/:id/dashboard?projectId=&days=30` (any member) returns everything the dashboard shows in one response, typed as `DashboardResponse` in `@devflow/shared`:

| Field                     | Contents                                                                  |
| ------------------------- | ------------------------------------------------------------------------- |
| `totals`                  | total, open, done, overdue, due within 7 days, unassigned, assigned to me |
| `byStatus`                | every status in board order, zeros included                               |
| `byPriority`              | open tasks per priority, most urgent first, zeros included                |
| `projects`                | active projects (≤ 50) with total, done, overdue and `progress` (0–1)     |
| `throughput`              | one `{ date, created, completed }` per day for the last `days` (7–90)     |
| `workload`                | open and overdue tasks per assignee, busiest first (≤ 20)                 |
| `overdueTasks`, `myTasks` | the 10 most overdue open tasks, and the caller's next 10 by due date      |

- Every figure is computed from the database on each request; nothing is hard-coded or cached. All queries run in one `REPEATABLE READ` transaction, so the numbers agree with each other even while people are editing (for example, `byStatus` always sums to `totals.total`).
- Tasks in archived projects are excluded, unless `projectId` selects that project.
- Days are UTC calendar days. "Overdue" means not done and due before today (UTC). "Completed" counts tasks by their `completedAt`, so a task that is reopened leaves the series.
- A typical call on the demo data takes under 100 ms. `(workspaceId, createdAt)` and `(workspaceId, completedAt)` indexes keep the daily series cheap. The web app refetches the dashboard when a real-time task event arrives.

## Real-time updates

Socket.IO runs on the API server at `/socket.io` (the Vite dev server proxies it). Event names and payloads are typed in `@devflow/shared` (`ServerToClientEvents`, `ClientToServerEvents`).

```ts
const socket = io({ auth: { token: accessToken } });
await socket.emitWithAck('workspace:subscribe', { workspaceId }); // { ok: true } for members
socket.on('task.updated', ({ task, actorId }) => {
  /* … */
});
```

- **Connecting** needs a valid access token whose session is still live. The socket is disconnected when that token expires (after a `session.expired` event); the client refreshes and reconnects. Signing out, refresh-token reuse detection and password resets disconnect the affected sockets immediately.
- **Workspace events** (`task.created`, `task.updated`, `task.deleted`, `project.changed`, `comment.*`, `attachment.*`) reach only sockets that subscribed, and subscribing checks membership; non-members get `NOT_FOUND`, exactly like unknown ids. Removing a member takes their sockets out of the room at once and sends them `workspace.access-revoked`.
- **Personal events** (`notification.created`, `workspace.access-revoked`) go to the user's own sockets without subscribing.
- **Ordering with the database:** events are queued during the transaction and sent only after it commits, so clients never see a change that was rolled back. Each event carries `actorId`, so a client can ignore echoes of its own changes.
- **Scaling out:** with more than one API instance, add the Socket.IO Redis adapter in `socket-server.ts` so events reach sockets connected to other instances.

## Web app

React 19 with React Router, TanStack Query for server state, and Tailwind CSS v4. Request schemas, response types and role rules come from `@devflow/shared`, so forms validate exactly like the API and the UI hides exactly the controls the API would refuse. The server still enforces everything.

- **Sessions:**
  - **Tokens:** the access token is kept in memory only, never in `localStorage`. On load the app calls `POST /api/auth/refresh`, so the httpOnly refresh cookie restores the session across reloads.
  - **Refreshing:** the token is refreshed a minute before it expires, and once on any `401` before the request is retried. Concurrent refreshes share one request.
  - **Other tabs:** sign-in and sign-out are mirrored to other tabs via `BroadcastChannel`.
  - **Signing out** clears every cached query, so the next person on the browser sees nothing of the last one's data.
- **Pages so far:**
  - sign in, register, forgot / reset password
  - accept an invitation (works signed out: it asks you to sign in or register with the invited email, then brings you back)
  - create a workspace
  - dashboard (the workspace home page)
  - projects: a list with progress, create, edit, team, archive
  - the Kanban board, with a task side panel
  - search, across every project
  - notifications (the bell in the sidebar)
  - members: invite, change roles, remove, leave
  - workspace settings: rename, change the URL, leave, delete
- **Kanban board** (`/w/:slug/projects/:projectId`):
  - **Mouse:** drag cards between columns and within a column.
  - **Keyboard:** focus a card and press Space to pick it up. Up and Down reorder it, Left and Right change its column, Space drops it and Escape cancels. Enter opens the task.
  - **Screen readers:** announcements describe each step.
  - **Instant moves:** the board updates immediately and the same fractional-index key the server will use is computed in the browser. If the server refuses, for example because the project was archived meanwhile, the board restores its snapshot, shows the reason and refetches.
  - **Quick add:** each column can add a task by title.
  - **Filters:** by text or key, assignee and priority.
  - **Archived projects:** the board is read-only.
- **Task panel** (`?task=<id>`, so it can be linked): edits the title, status, priority, assignee, due date, estimate, labels (and creates new ones) and the description. Each field saves on change or blur. The reporter and admins can delete the task.
- **Collaboration in the task panel:**
  - **Attachments:** upload, download and delete files. Downloads are fetched with the bearer token, then handed to the browser.
  - **Comments:** oldest first. Ctrl/⌘+Enter sends. Authors can edit; authors and admins can delete.
  - **History:** the task's activity, written as sentences such as "moved this task from To do to Done".
- **Notifications:**
  - **The bell:** shows the unread count across all workspaces. Its panel lists recent notifications, with an unread-only filter and "mark all read".
  - **Opening one** marks it read and goes to `/w/:slug/tasks/:id`, a stable task link that opens the task on its board.
- **Search** (`/w/:slug/search`): text or key, project, status, priority, assignee (me, unassigned, anyone), label, due date (overdue, next 7 days, custom range), archived projects, and sort. Every filter lives in the URL, so a search can be shared or bookmarked.
- **Dashboard** (`/w/:slug/dashboard`), filtered by project and time range:
  - **Headline numbers:** open, overdue, due within 7 days, done, assigned to me, unassigned.
  - **Created vs completed:** a line chart with a hover or keyboard crosshair and tooltip, labels at the line ends, and a table view.
  - **Bars:** by status and by priority.
  - **Rows:** project progress and workload, each row showing its figures.
  - **Lists:** the most overdue tasks, your next tasks, and recent activity.
  - **Charting:** hand-built SVG, no chart library. The two series colours were checked with a colour-vision-deficiency validator in both themes; the colour never carries meaning alone, because labels, figures and a table are always available.
- **Real-time:** the app keeps one Socket.IO connection per tab and subscribes to the open workspace.
  - **Updates:** task and project events from other people are patched into the cached board and lists. Comments and attachments refresh the open task, notifications refresh the bell, and the dashboard and search results refetch. Changes appear without reloading.
  - **Reconnecting:** everything is refetched after a reconnect, because events may have been missed. When the server drops the socket (token expiry, sign-out), the client refreshes the session and reconnects.
  - **Removed from the workspace:** the app leaves it at once.
- **Routing:** `/w/:slug/…` is scoped to one workspace, and `/` opens the last workspace you used. Signed-out visitors are sent to sign in and returned afterwards; only same-site `next` paths are accepted.
- **Accessibility and layout:**
  - Every field has a label, with errors linked to it via `aria-describedby`.
  - Dialogs use the native `<dialog>` element, so focus is trapped and Escape closes them.
  - Menus work with the keyboard: arrow keys, Home, End and Escape.
  - The sidebar collapses into a drawer on small screens.
  - Reduced-motion preferences are respected.
- **Theme:** light, dark or system, chosen in the account menu and applied before first paint.
- **Tests:** Vitest with Testing Library in jsdom (`pnpm --filter @devflow/web test`).
  - **Unit tests:** the API client's refresh logic, the board model (grouping, moves, anchors), and optimistic moves with rollback.
  - **Flow tests:** the main flows run through the real routes, with `fetch` mocked and a fake socket that lets tests play server events.
  - **End to end:** browser tests with Playwright come in milestone 12.

## Testing

| Level       | Command         | What runs                                                                   |
| ----------- | --------------- | --------------------------------------------------------------------------- |
| Unit        | `pnpm test`     | Pure logic in both apps: permissions, ordering keys, parsers, formatting    |
| Integration | `pnpm test`     | The API over HTTP (Supertest) and Socket.IO against `devflow_test`          |
| Web         | `pnpm test`     | Pages and flows in jsdom with Testing Library; `fetch` and the socket faked |
| End to end  | `pnpm test:e2e` | Chromium against the real API, web app, database and Mailpit                |

- **End-to-end tests** start their own API and web servers on ports 4310 and 5310 against a separate `devflow_e2e` database. Each run applies the migrations, clears the previous run's data and loads the demo data. They cover:
  - registration, sign-in and sessions
  - the full sign-up → workspace → project → board → comment → dashboard flow
  - drag and drop with the mouse and with the keyboard
  - two users seeing each other's changes live
  - accepting an emailed invitation
  - cross-workspace isolation, in the UI and directly against the API
- **Against a running deployment:** `E2E_BASE_URL=http://localhost:8080 pnpm test:e2e` tests the Docker stack. In that mode the tests change the data in that deployment.
- **Reports:** a failed test leaves a trace and screenshots in `e2e/test-results`, and an HTML report in `e2e/playwright-report`.

## Deploying

The Docker images are production builds. The API runs as an unprivileged user with production dependencies only. Before exposing DevFlow publicly:

- **HTTPS and the web origin:** serve over HTTPS and set `WEB_ORIGIN` to the public `https://` origin. The refresh cookie then gets `Secure` automatically.
- **Proxies:** set `TRUST_PROXY_HOPS` to the number of proxies in front of the API (nginx counts as one).
- **Secrets:** use a real secret store for `JWT_ACCESS_SECRET` and the database credentials. Placeholder secrets are refused in production.
- **Migrations:** run `prisma migrate deploy` as a release step. The `migrate` service in `docker-compose.yml` shows how.
- **Several API instances:** move rate-limit counters to a shared store (Redis), add the Socket.IO Redis adapter, and put attachments in object storage (see [File storage](#file-storage)).
- **Email:** set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` and `MAIL_FROM` for a real provider.

## Known issues

- **Prisma and pg 9.** Prisma 7's `pg` adapter loads relations in parallel on the one connection of an interactive transaction. `pg` 8 queues these queries and logs a deprecation warning; `pg` 9 will reject them. DevFlow's own code never overlaps queries in a transaction (the dashboard uses a single batched transaction). Keep `pg` on 8.x until the adapter changes.
- **Days are UTC days.** "Overdue", "due soon" and the throughput chart use UTC calendar days, not each viewer's local time zone.
- **Bundle size.** The main web bundle is about 180 kB gzipped; the board and search pages load on demand.

## Environment

All variables are documented in [.env.example](.env.example). The API validates them with Zod on startup and exits with a list of invalid variable names (never their values). A placeholder `JWT_ACCESS_SECRET` is rejected when `NODE_ENV=production`.

## Roadmap

1. ~~Monorepo scaffold, linting, env validation, Docker Compose~~
2. ~~Prisma schema, migrations, seed data~~
3. ~~API foundation: app factory, errors, validation, test harness~~
4. ~~Authentication~~
5. ~~Workspaces, members, invitations, roles~~
6. ~~Projects, tasks, labels, ordering, search/filters~~
7. ~~Comments, notifications, real-time, attachments~~
8. ~~Dashboard endpoints~~
9. ~~Web app shell and auth~~
10. ~~Projects and Kanban board~~
11. ~~Comments, notifications, search, dashboard UI~~
12. ~~End-to-end tests, Dockerfiles, full `docker compose up`~~
