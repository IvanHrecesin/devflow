import type {
  AcceptInvitationResponse,
  ApiErrorBody,
  InvitationItem,
  InvitationPreviewResponse,
  InvitationResponse,
  Paginated,
  Role,
} from '@devflow/shared';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../../src/lib/tokens.js';
import { createTestApp, TEST_WEB_ORIGIN } from '../helpers/app.js';
import { disconnectTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import { MemoryMailer } from '../helpers/mailer.js';
import {
  addMember,
  as,
  createWorkspace,
  roleOf,
  signUp,
  type TestUser,
} from '../helpers/workspaces.js';

const prisma = getTestPrisma();
let app: Express;
let mailer: MemoryMailer;
let workspaceId: string;
let owner: TestUser;
let admin: TestUser;
let member: TestUser;

beforeEach(async () => {
  await resetDatabase();
  mailer = new MemoryMailer();
  app = createTestApp({ mailer });
  owner = await signUp(app, 'Ava');
  admin = await signUp(app, 'Marcus');
  member = await signUp(app, 'Priya');
  workspaceId = (await createWorkspace(app, owner)).id;
  await addMember(workspaceId, admin, 'ADMIN');
  await addMember(workspaceId, member, 'MEMBER');
});

afterAll(async () => {
  await disconnectTestPrisma();
});

const invitationsUrl = () => `/api/workspaces/${workspaceId}/invitations`;

async function invite(actor: TestUser, email: string, role: Role = 'MEMBER') {
  const res = await as(app, actor).post(invitationsUrl()).send({ email, role }).expect(201);
  return (res.body as InvitationResponse).invitation;
}

function tokenFromLastEmail(to: string): string {
  const text = mailer.lastTo(to)?.text ?? '';
  const match = /\/invite#token=([A-Za-z0-9_-]+)/.exec(text);
  if (!match?.[1]) throw new Error(`no invitation emailed to ${to}`);
  return match[1];
}

const preview = (token: string) => request(app).post('/api/invitations/preview').send({ token });
const accept = (user: TestUser, token: string) =>
  as(app, user).post('/api/invitations/accept').send({ token });

describe('creating invitations', () => {
  it('emails a link and stores only a hash of the token', async () => {
    const invitation = await invite(admin, 'New.Person@Example.com', 'ADMIN');
    expect(invitation).toMatchObject({
      email: 'new.person@example.com',
      role: 'ADMIN',
      invitedBy: { id: admin.id, name: 'Marcus' },
    });
    expect(JSON.stringify(invitation)).not.toMatch(/token/i);

    const message = mailer.lastTo('new.person@example.com');
    expect(message?.subject).toBe('Marcus invited you to Acme Product on DevFlow');
    const token = tokenFromLastEmail('new.person@example.com');
    expect(message?.text).toContain(`${TEST_WEB_ORIGIN}/invite#token=${token}`);

    const row = await prisma.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
    expect(row.tokenHash).toBe(hashToken(token));
    const days = (row.expiresAt.getTime() - row.createdAt.getTime()) / 86_400_000;
    expect(days).toBeCloseTo(7, 1);
  });

  it('forbids members, and admins inviting owners', async () => {
    await as(app, member).post(invitationsUrl()).send({ email: 'x@example.com' }).expect(403);
    await as(app, admin)
      .post(invitationsUrl())
      .send({ email: 'x@example.com', role: 'OWNER' })
      .expect(403);
    await invite(owner, 'x@example.com', 'OWNER');
    expect(mailer.sent).toHaveLength(1);
  });

  it('refuses to invite an existing member', async () => {
    const res = await as(app, admin)
      .post(invitationsUrl())
      .send({ email: 'PRIYA@example.com' })
      .expect(409);
    expect((res.body as ApiErrorBody).error.code).toBe('CONFLICT');
  });

  it('replaces an earlier invitation to the same address', async () => {
    await invite(admin, 'new@example.com');
    const first = tokenFromLastEmail('new@example.com');
    await invite(admin, 'new@example.com', 'ADMIN');
    const second = tokenFromLastEmail('new@example.com');

    await preview(first).expect(404);
    const res = await preview(second).expect(200);
    expect((res.body as InvitationPreviewResponse).invitation.role).toBe('ADMIN');
  });
});

describe('listing and revoking', () => {
  it('lists only pending invitations, to admins', async () => {
    const kept = await invite(admin, 'kept@example.com');
    const revoked = await invite(admin, 'revoked@example.com');
    const expired = await invite(admin, 'expired@example.com');
    await as(app, admin).delete(`${invitationsUrl()}/${revoked.id}`).expect(204);
    await prisma.invitation.update({
      where: { id: expired.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const res = await as(app, admin).get(invitationsUrl()).expect(200);
    const page = res.body as Paginated<InvitationItem>;
    expect(page.items.map((i) => i.id)).toEqual([kept.id]);

    await as(app, member).get(invitationsUrl()).expect(403);
  });

  it('makes a revoked link unusable', async () => {
    const invitation = await invite(admin, 'new@example.com');
    const token = tokenFromLastEmail('new@example.com');
    await as(app, owner).delete(`${invitationsUrl()}/${invitation.id}`).expect(204);
    await preview(token).expect(404);
    await as(app, owner).delete(`${invitationsUrl()}/${invitation.id}`).expect(404);
  });
});

describe('POST /api/invitations/preview', () => {
  it('shows the invitation without signing in', async () => {
    await invite(admin, 'new@example.com');
    const res = await preview(tokenFromLastEmail('new@example.com')).expect(200);
    expect((res.body as InvitationPreviewResponse).invitation).toMatchObject({
      email: 'new@example.com',
      role: 'MEMBER',
      workspace: { name: 'Acme Product', slug: 'acme-product' },
      invitedBy: { name: 'Marcus' },
    });
    expect(JSON.stringify(res.body)).not.toContain(admin.id);
  });

  it('gives one answer for unknown and expired tokens', async () => {
    await invite(admin, 'new@example.com');
    const token = tokenFromLastEmail('new@example.com');
    await prisma.invitation.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await preview(token).expect(404);
    const unknown = await preview('made-up').expect(404);
    expect((expired.body as ApiErrorBody).error.message).toBe(
      (unknown.body as ApiErrorBody).error.message,
    );
  });
});

describe('POST /api/invitations/accept', () => {
  it('adds the invitee with the invited role, logs it and tells the inviter', async () => {
    await invite(admin, 'leo@example.com', 'ADMIN');
    const token = tokenFromLastEmail('leo@example.com');
    const leo = await signUp(app, 'Leo');

    const res = await accept(leo, token).expect(200);
    expect((res.body as AcceptInvitationResponse).workspace).toMatchObject({
      id: workspaceId,
      role: 'ADMIN',
    });
    expect(await roleOf(workspaceId, leo)).toBe('ADMIN');

    const joined = await prisma.activity.findFirstOrThrow({ where: { type: 'MEMBER_JOINED' } });
    expect(joined).toMatchObject({ workspaceId, actorId: leo.id });
    const notice = await prisma.notification.findFirstOrThrow({
      where: { type: 'INVITATION_ACCEPTED' },
    });
    expect(notice).toMatchObject({ userId: admin.id, actorId: leo.id, workspaceId });

    await as(app, leo).get(`/api/workspaces/${workspaceId}`).expect(200);
  });

  it('works only once', async () => {
    await invite(admin, 'leo@example.com');
    const token = tokenFromLastEmail('leo@example.com');
    const leo = await signUp(app, 'Leo');
    await accept(leo, token).expect(200);
    await accept(leo, token).expect(404);
  });

  it('refuses a signed-in user with a different email', async () => {
    await invite(admin, 'leo@example.com');
    const token = tokenFromLastEmail('leo@example.com');
    const sofia = await signUp(app, 'Sofia');

    const res = await accept(sofia, token).expect(403);
    expect((res.body as ApiErrorBody).error.message).toMatch(/different email/);
    expect(await roleOf(workspaceId, sofia)).toBeUndefined();
    await preview(token).expect(200); // still usable by the right person
  });

  it('requires sign-in', async () => {
    await invite(admin, 'leo@example.com');
    await request(app)
      .post('/api/invitations/accept')
      .send({ token: tokenFromLastEmail('leo@example.com') })
      .expect(401);
  });

  it('keeps the current role of someone who is already a member', async () => {
    const leo = await signUp(app, 'Leo');
    await invite(admin, 'leo@example.com', 'ADMIN');
    const token = tokenFromLastEmail('leo@example.com');
    await addMember(workspaceId, leo, 'MEMBER'); // joined some other way meanwhile

    const res = await accept(leo, token).expect(200);
    expect((res.body as AcceptInvitationResponse).workspace.role).toBe('MEMBER');
    expect(await prisma.activity.count({ where: { type: 'MEMBER_JOINED' } })).toBe(0);
  });

  it('rejects an expired invitation', async () => {
    await invite(admin, 'leo@example.com');
    const token = tokenFromLastEmail('leo@example.com');
    await prisma.invitation.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const leo = await signUp(app, 'Leo');
    await accept(leo, token).expect(404);
  });
});
