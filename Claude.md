# Claude Code Instructions — DevFlow SaaS

You are the senior engineer responsible for building **DevFlow**, a polished, production-minded project management SaaS inspired by Linear, Trello, and Jira. Build a working application, not a static mockup.

## Product goal
Teams can create workspaces, invite members, manage projects and tasks on Kanban boards, collaborate through comments, and monitor progress through dashboards.

## Required stack
- Frontend: React, TypeScript, Vite, Tailwind CSS
- Backend: Node.js, Express, TypeScript
- Database: PostgreSQL
- ORM: Prisma
- Authentication: secure access/refresh-token flow; hash passwords with Argon2 or bcrypt
- Real-time: Socket.IO for task and notification updates
- Validation: Zod
- Testing: Vitest, Supertest, Playwright
- Local environment: Docker Compose

Prefer current stable package versions. Do not add dependencies without a clear reason.

## Core functionality
1. Authentication: register, login, logout, refresh session, current-user endpoint, password reset flow prepared for email integration.
2. Workspaces: create workspace, membership, invitations, and workspace switching.
3. Roles and permissions: OWNER, ADMIN, MEMBER. Enforce permissions on the server, not only in the UI.
4. Projects: create, edit, archive, set description, status, dates, and project members.
5. Tasks: title, description, status, priority, assignee, reporter, due date, labels, estimate, and ordering.
6. Kanban: drag-and-drop between columns and reorder tasks; persist changes reliably.
7. Collaboration: task comments, activity history, and notifications.
8. Dashboard: task totals, overdue work, project progress, and charts.
9. Search and filters: search tasks and filter by status, priority, assignee, project, and due date.
10. Attachments: implement a safe local development storage abstraction; document how to switch to object storage.

## Engineering requirements
- Use a monorepo with `apps/web`, `apps/api`, and shared packages where useful.
- Keep frontend components, pages, hooks, API clients, and domain types organized by feature.
- Keep backend routes/controllers/services/repositories separated where that improves clarity; avoid needless abstraction.
- Use Prisma migrations and seed data. Never rely on `prisma db push` as the production migration strategy.
- Add database indexes for common workspace/project/task queries.
- Use transactions for multi-step operations that must remain consistent.
- Validate all incoming data with Zod and return consistent error responses.
- Add pagination to potentially large lists.
- Add rate limiting to authentication endpoints and secure CORS, cookies, and headers.
- Do not expose secrets or stack traces to clients.
- Include accessible labels, keyboard support, responsive layouts, loading states, empty states, and useful error states.
- Use optimistic UI only where rollback behavior is implemented.
- Avoid fake buttons, dead links, placeholder charts, and hard-coded dashboard numbers.

## UI direction
Create a clean, premium productivity interface: restrained neutral palette, clear typography, subtle borders, compact data-dense layouts, polished Kanban cards, useful hover/focus states, and a responsive sidebar. Support light and dark themes if practical. The UI should feel cohesive rather than like a generic component demo.

## Data model
At minimum model User, Workspace, WorkspaceMember, Invitation, Project, ProjectMember, Task, Label, TaskLabel, Comment, Activity, and Notification. Choose explicit enums for role, task status, and priority. Add created/updated timestamps and ownership relations.

## Development workflow
1. Inspect the repository before changing anything.
2. Write a concise implementation plan and propose the folder structure.
3. Scaffold the monorepo, linting, formatting, environment validation, and Docker Compose.
4. Implement database schema, migrations, seed data, and API tests first.
5. Implement authentication and authorization before protected features.
6. Build the frontend feature by feature and connect it to real API endpoints.
7. Run typecheck, lint, unit tests, integration tests, and production builds after meaningful milestones.
8. Fix failures; do not suppress TypeScript errors or weaken tests to get a green build.
9. Keep `README.md`, `.env.example`, and setup instructions current.

## Definition of done
- A new developer can run the project locally by following the README.
- A seeded demo workspace can be explored.
- A user can register, sign in, create a workspace/project/task, move tasks on the board, comment, and see dashboard updates.
- Server-side authorization prevents cross-workspace data access.
- Tests cover critical auth, permission, task mutation, and core UI flows.
- `docker compose up` starts all required local services.
- No secrets are committed.

## Working agreement
Before large changes, explain the plan briefly. Make focused, reviewable changes. Prefer readable code over clever code. If a requirement is ambiguous, choose a sensible secure default and document it. Do not claim a feature is complete unless it is implemented and tested.
