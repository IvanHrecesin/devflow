import type {
  CreateProjectInput,
  CreateTaskInput,
  Paginated,
  ProjectItem,
  ProjectResponse,
  TaskDetail,
  TaskItem,
  TaskResponse,
  TaskStatus,
} from '@devflow/shared';
import type { Express } from 'express';
import { as, type TestUser } from './workspaces.js';

export async function createProject(
  app: Express,
  user: TestUser,
  workspaceId: string,
  input: Partial<CreateProjectInput> = {},
): Promise<ProjectItem> {
  const res = await as(app, user)
    .post(`/api/workspaces/${workspaceId}/projects`)
    .send({ key: 'WEB', name: 'Website', ...input });
  if (res.status !== 201) throw new Error(`createProject: ${res.status} ${res.text}`);
  return (res.body as ProjectResponse).project;
}

export async function createTask(
  app: Express,
  user: TestUser,
  workspaceId: string,
  input: Partial<CreateTaskInput> & { projectId: string },
): Promise<TaskDetail> {
  const res = await as(app, user)
    .post(`/api/workspaces/${workspaceId}/tasks`)
    .send({ title: 'A task', ...input });
  if (res.status !== 201) throw new Error(`createTask: ${res.status} ${res.text}`);
  return (res.body as TaskResponse).task;
}

/** Task keys of one board column, top to bottom. */
export async function column(
  app: Express,
  user: TestUser,
  workspaceId: string,
  projectId: string,
  status: TaskStatus,
): Promise<string[]> {
  const res = await as(app, user)
    .get(`/api/workspaces/${workspaceId}/tasks`)
    .query({ projectId, status, sort: 'position', limit: 100 })
    .expect(200);
  return (res.body as Paginated<TaskItem>).items.map((t) => t.key);
}

/** Follows nextCursor until the end and returns every item. */
export async function fetchAll<T>(
  get: (cursor: string | undefined) => Promise<Paginated<T>>,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  for (let guard = 0; guard < 100; guard++) {
    const page = await get(cursor);
    all.push(...page.items);
    if (!page.nextCursor) return all;
    cursor = page.nextCursor;
  }
  throw new Error('fetchAll: too many pages');
}
