import type { InvitationResponse } from '@devflow/shared';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from '../helpers/app.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import {
  addMember,
  as,
  createWorkspace,
  roleOf,
  signUp,
  type TestUser,
} from '../helpers/workspaces.js';

/**
 * Leo owns Northwind; Ava owns Acme. Leo is an OWNER — the most privileged
 * role — but only of his own workspace. None of that may reach into Acme.
 */
const prisma = getTestPrisma();
let app: Express;
let ava: TestUser;
let priya: TestUser;
let leo: TestUser;
let acme: string;
let northwind: string;
let acmeInvitationId: string;

beforeAll(async () => {
  await resetDatabase();
  app = createTestApp();
  ava = await signUp(app, 'Ava');
  priya = await signUp(app, 'Priya');
  leo = await signUp(app, 'Leo');
  acme = (await createWorkspace(app, ava, 'Acme')).id;
  northwind = (await createWorkspace(app, leo, 'Northwind')).id;
  await addMember(acme, priya, 'MEMBER');
  const res = await as(app, ava)
    .post(`/api/workspaces/${acme}/invitations`)
    .send({ email: 'new@example.com' })
    .expect(201);
  acmeInvitationId = (res.body as InvitationResponse).invitation.id;
});

afterAll(async () => {
  await disconnectTestPrisma();
});

describe('an owner of another workspace gets 404 on everything in Acme', () => {
  const routes: [string, (leoApi: ReturnType<typeof as>) => Promise<{ status: number }>][] = [
    ['GET workspace', (api) => api.get(`/api/workspaces/${acme}`)],
    ['PATCH workspace', (api) => api.patch(`/api/workspaces/${acme}`).send({ name: 'Pwned' })],
    ['DELETE workspace', (api) => api.delete(`/api/workspaces/${acme}`)],
    ['GET members', (api) => api.get(`/api/workspaces/${acme}/members`)],
    [
      'PATCH member',
      (api) => api.patch(`/api/workspaces/${acme}/members/${priya.id}`).send({ role: 'OWNER' }),
    ],
    ['DELETE member', (api) => api.delete(`/api/workspaces/${acme}/members/${priya.id}`)],
    ['GET invitations', (api) => api.get(`/api/workspaces/${acme}/invitations`)],
    [
      'POST invitation',
      (api) => api.post(`/api/workspaces/${acme}/invitations`).send({ email: 'leo2@example.com' }),
    ],
    [
      'DELETE invitation',
      (api) => api.delete(`/api/workspaces/${acme}/invitations/${acmeInvitationId}`),
    ],
  ];

  it.each(routes)('%s', async (_label, call) => {
    const res = await call(as(app, leo));
    expect(res.status).toBe(404);
  });

  it('left Acme untouched', async () => {
    const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: acme } });
    expect(workspace.name).toBe('Acme');
    expect(await roleOf(acme, priya)).toBe('MEMBER');
    expect(await roleOf(acme, leo)).toBeUndefined();
    const invitation = await prisma.invitation.findUniqueOrThrow({
      where: { id: acmeInvitationId },
    });
    expect(invitation.revokedAt).toBeNull();
    expect(await prisma.invitation.count({ where: { email: 'leo2@example.com' } })).toBe(0);
  });
});

describe("Acme ids used through Leo's own workspace", () => {
  it('cannot revoke an Acme invitation', async () => {
    await as(app, leo)
      .delete(`/api/workspaces/${northwind}/invitations/${acmeInvitationId}`)
      .expect(404);
    const invitation = await prisma.invitation.findUniqueOrThrow({
      where: { id: acmeInvitationId },
    });
    expect(invitation.revokedAt).toBeNull();
  });

  it('cannot change or remove an Acme member', async () => {
    await as(app, leo)
      .patch(`/api/workspaces/${northwind}/members/${priya.id}`)
      .send({ role: 'ADMIN' })
      .expect(404);
    await as(app, leo).delete(`/api/workspaces/${northwind}/members/${priya.id}`).expect(404);
    expect(await roleOf(acme, priya)).toBe('MEMBER');
  });
});
