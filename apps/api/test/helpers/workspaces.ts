import type { Role, WorkspaceDetail, WorkspaceResponse } from '@devflow/shared';
import type { Express } from 'express';
import request from 'supertest';
import { register } from './auth.js';
import { getTestPrisma } from './db.js';

export interface TestUser {
  id: string;
  email: string;
  name: string;
  token: string;
}

/** Registers a user through the API and returns their access token. */
export async function signUp(app: Express, name: string): Promise<TestUser> {
  const email = `${name.toLowerCase()}@example.com`;
  const { body, accessToken } = await register(app, { name, email });
  return { id: body.user.id, email, name, token: accessToken };
}

/** Authenticated Supertest calls for one user. */
export function as(app: Express, user: TestUser) {
  const auth = `Bearer ${user.token}`;
  return {
    get: (url: string) => request(app).get(url).set('Authorization', auth),
    post: (url: string) => request(app).post(url).set('Authorization', auth),
    patch: (url: string) => request(app).patch(url).set('Authorization', auth),
    delete: (url: string) => request(app).delete(url).set('Authorization', auth),
  };
}

export async function createWorkspace(
  app: Express,
  owner: TestUser,
  name = 'Acme Product',
): Promise<WorkspaceDetail> {
  const res = await as(app, owner).post('/api/workspaces').send({ name }).expect(201);
  return (res.body as WorkspaceResponse).workspace;
}

/** Adds a membership directly, to keep test setup fast. */
export async function addMember(workspaceId: string, user: TestUser, role: Role) {
  await getTestPrisma().workspaceMember.create({
    data: { workspaceId, userId: user.id, role },
  });
}

export async function roleOf(workspaceId: string, user: TestUser): Promise<Role | undefined> {
  const member = await getTestPrisma().workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: user.id } },
  });
  return member?.role;
}
