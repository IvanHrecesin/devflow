import type { ApiErrorBody, WorkspaceListResponse, WorkspaceResponse } from '@devflow/shared';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import { addMember, as, createWorkspace, signUp, type TestUser } from '../helpers/workspaces.js';

const prisma = getTestPrisma();
let app: Express;
let ava: TestUser;

beforeEach(async () => {
  await resetDatabase();
  app = createTestApp();
  ava = await signUp(app, 'Ava');
});

afterAll(async () => {
  await disconnectTestPrisma();
});

const codeOf = (body: unknown) => (body as ApiErrorBody).error.code;

describe('authentication', () => {
  it('is required for every workspace route', async () => {
    await request(app).get('/api/workspaces').expect(401);
    await request(app).post('/api/workspaces').send({ name: 'Acme' }).expect(401);
  });
});

describe('POST /api/workspaces', () => {
  it('creates a workspace with the caller as owner and a derived slug', async () => {
    const res = await as(app, ava).post('/api/workspaces').send({ name: 'Acme Product' });
    expect(res.status).toBe(201);
    const { workspace } = res.body as WorkspaceResponse;
    expect(workspace).toMatchObject({
      name: 'Acme Product',
      slug: 'acme-product',
      role: 'OWNER',
      memberCount: 1,
    });

    const member = await prisma.workspaceMember.findFirstOrThrow({
      where: { workspaceId: workspace.id },
    });
    expect(member).toMatchObject({ userId: ava.id, role: 'OWNER' });
  });

  it('adds a suffix when a derived slug is taken', async () => {
    await createWorkspace(app, ava, 'Acme');
    const second = await createWorkspace(app, ava, 'Acme');
    expect(second.slug).toMatch(/^acme-[0-9a-f]{6}$/);
  });

  it('rejects an explicit slug that is taken', async () => {
    await createWorkspace(app, ava, 'Acme');
    const res = await as(app, ava)
      .post('/api/workspaces')
      .send({ name: 'Other', slug: 'acme' })
      .expect(409);
    expect(codeOf(res.body)).toBe('CONFLICT');
  });

  it('validates name and slug', async () => {
    const res = await as(app, ava)
      .post('/api/workspaces')
      .send({ name: 'x', slug: 'Bad Slug!' })
      .expect(400);
    const paths = ((res.body as ApiErrorBody).error.details as { path: string }[]).map(
      (d) => d.path,
    );
    expect(paths).toEqual(['body.name', 'body.slug']);
  });
});

describe('GET /api/workspaces', () => {
  it("lists only the caller's workspaces with their role, by name", async () => {
    const zeta = await createWorkspace(app, ava, 'Zeta');
    const marcus = await signUp(app, 'Marcus');
    const beta = await createWorkspace(app, marcus, 'Beta');
    await createWorkspace(app, marcus, 'Hidden');
    await addMember(beta.id, ava, 'MEMBER');

    const res = await as(app, ava).get('/api/workspaces').expect(200);
    const { items } = res.body as WorkspaceListResponse;
    expect(items.map((w) => [w.name, w.role])).toEqual([
      ['Beta', 'MEMBER'],
      ['Zeta', 'OWNER'],
    ]);
    expect(items.map((w) => w.id)).toContain(zeta.id);
  });
});

describe('GET /api/workspaces/:id', () => {
  it('returns the workspace to a member', async () => {
    const created = await createWorkspace(app, ava);
    const res = await as(app, ava).get(`/api/workspaces/${created.id}`).expect(200);
    expect((res.body as WorkspaceResponse).workspace).toEqual(created);
  });

  it('answers a non-member exactly like a workspace that does not exist', async () => {
    const created = await createWorkspace(app, ava);
    const outsider = await signUp(app, 'Leo');
    const hidden = await as(app, outsider).get(`/api/workspaces/${created.id}`).expect(404);
    const missing = await as(app, outsider)
      .get('/api/workspaces/01936f6e-7b1a-7c00-8000-000000000000')
      .expect(404);
    const strip = (body: unknown) => {
      const { code, message } = (body as ApiErrorBody).error;
      return { code, message };
    };
    expect(strip(hidden.body)).toEqual(strip(missing.body));
  });

  it('rejects a malformed id', async () => {
    await as(app, ava).get('/api/workspaces/not-a-uuid').expect(400);
  });
});

describe('PATCH /api/workspaces/:id', () => {
  it('lets an admin rename the workspace and change its slug', async () => {
    const workspace = await createWorkspace(app, ava);
    const marcus = await signUp(app, 'Marcus');
    await addMember(workspace.id, marcus, 'ADMIN');

    const res = await as(app, marcus)
      .patch(`/api/workspaces/${workspace.id}`)
      .send({ name: 'Acme Inc', slug: 'acme-inc' })
      .expect(200);
    expect((res.body as WorkspaceResponse).workspace).toMatchObject({
      name: 'Acme Inc',
      slug: 'acme-inc',
      role: 'ADMIN',
      memberCount: 2,
    });
  });

  it('forbids members', async () => {
    const workspace = await createWorkspace(app, ava);
    const priya = await signUp(app, 'Priya');
    await addMember(workspace.id, priya, 'MEMBER');
    const res = await as(app, priya)
      .patch(`/api/workspaces/${workspace.id}`)
      .send({ name: 'Mine now' })
      .expect(403);
    expect(codeOf(res.body)).toBe('FORBIDDEN');
  });

  it('rejects a taken slug and an empty update', async () => {
    const workspace = await createWorkspace(app, ava, 'Acme');
    await createWorkspace(app, ava, 'Taken');
    await as(app, ava).patch(`/api/workspaces/${workspace.id}`).send({ slug: 'taken' }).expect(409);
    await as(app, ava).patch(`/api/workspaces/${workspace.id}`).send({}).expect(400);
  });
});

describe('DELETE /api/workspaces/:id', () => {
  it('is owner-only and removes everything in the workspace', async () => {
    const workspace = await createWorkspace(app, ava);
    const marcus = await signUp(app, 'Marcus');
    await addMember(workspace.id, marcus, 'ADMIN');
    await prisma.project.create({
      data: { workspaceId: workspace.id, key: 'WEB', name: 'Website', createdById: ava.id },
    });

    await as(app, marcus).delete(`/api/workspaces/${workspace.id}`).expect(403);
    await as(app, ava).delete(`/api/workspaces/${workspace.id}`).expect(204);

    expect(await prisma.workspace.count()).toBe(0);
    expect(await prisma.workspaceMember.count()).toBe(0);
    expect(await prisma.project.count()).toBe(0);
    await as(app, ava).get(`/api/workspaces/${workspace.id}`).expect(404);
  });
});
