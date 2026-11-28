import { randomUUID } from 'node:crypto';
import type { AuthUser } from '@devflow/shared';
import type { Env } from '../../config/env.js';
import { badRequest, conflict, unauthorized } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';
import type { Mailer } from '../../lib/mailer.js';
import { hashPassword, passwordNeedsRehash, verifyPassword } from '../../lib/password.js';
import { Prisma, type PrismaClient } from '../../lib/prisma.js';
import type { RealtimeHub } from '../../realtime/hub.js';
import { generateOpaqueToken, hashToken } from '../../lib/tokens.js';
import { signAccessToken, verifyAccessToken } from './access-token.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

/**
 * Two tabs sharing one cookie can refresh at the same moment; the loser
 * presents a token that was rotated a few milliseconds earlier. Within this
 * window that is treated as a benign race (401, retry with the new cookie)
 * rather than theft, which would sign the user out everywhere.
 */
export const REFRESH_REUSE_GRACE_MS = 10_000;

export interface ClientMeta {
  userAgent?: string | undefined;
  ipAddress?: string | undefined;
}

export interface IssuedSession {
  user: AuthUser;
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface AuthContext {
  userId: string;
  sessionFamilyId: string;
  /** When the presented access token stops being valid. */
  expiresAt: Date;
}

interface AuthServiceDeps {
  prisma: PrismaClient;
  env: Env;
  mailer: Mailer;
  logger: Logger;
  realtime: RealtimeHub;
}

const userSelect = {
  id: true,
  email: true,
  name: true,
  avatarUrl: true,
  createdAt: true,
} as const;

type SelectedUser = Prisma.UserGetPayload<{ select: typeof userSelect }>;

function toAuthUser(user: SelectedUser): AuthUser {
  return { ...user, createdAt: user.createdAt.toISOString() };
}

const invalidCredentials = () => unauthorized('Invalid email or password.');
const invalidSession = () => unauthorized('Your session has expired. Please sign in again.');
const invalidResetToken = () => badRequest('This reset link is invalid or has expired.');

export type AuthService = ReturnType<typeof createAuthService>;

export function createAuthService({ prisma, env, mailer, logger, realtime }: AuthServiceDeps) {
  const accessConfig = { secret: env.JWT_ACCESS_SECRET, ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS };

  // Verified against when the email is unknown, so both paths cost the same.
  let dummyHash: Promise<string> | undefined;
  const getDummyHash = () => (dummyHash ??= hashPassword(generateOpaqueToken()));

  function newRefreshToken(now: Date) {
    const token = generateOpaqueToken();
    return {
      token,
      tokenHash: hashToken(token),
      expiresAt: new Date(now.getTime() + env.REFRESH_TOKEN_TTL_DAYS * DAY_MS),
    };
  }

  function sessionMeta(meta: ClientMeta) {
    return {
      userAgent: meta.userAgent?.slice(0, 512) ?? null,
      ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
    };
  }

  async function issue(
    user: SelectedUser,
    familyId: string,
    refresh: { token: string; expiresAt: Date },
    now: Date,
  ): Promise<IssuedSession> {
    const accessToken = await signAccessToken(
      { userId: user.id, sessionFamilyId: familyId },
      accessConfig,
      now,
    );
    return {
      user: toAuthUser(user),
      accessToken,
      expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
      refreshToken: refresh.token,
      refreshExpiresAt: refresh.expiresAt,
    };
  }

  /** Starts a new refresh-token family for a user who just proved their identity. */
  async function startSession(user: SelectedUser, meta: ClientMeta): Promise<IssuedSession> {
    const now = new Date();
    const refresh = newRefreshToken(now);
    const familyId = randomUUID();
    await prisma.session.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash: refresh.tokenHash,
        expiresAt: refresh.expiresAt,
        ...sessionMeta(meta),
      },
    });
    return issue(user, familyId, refresh, now);
  }

  async function revokeFamily(familyId: string, now = new Date()): Promise<void> {
    await prisma.session.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now },
    });
    realtime.disconnectSession(familyId);
  }

  return {
    async register(
      input: { name: string; email: string; password: string },
      meta: ClientMeta,
    ): Promise<IssuedSession> {
      const emailTaken = () => conflict('An account with this email already exists.');
      if (await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
        throw emailTaken();
      }
      const passwordHash = await hashPassword(input.password);
      let user: SelectedUser;
      try {
        user = await prisma.user.create({
          data: { name: input.name, email: input.email, passwordHash },
          select: userSelect,
        });
      } catch (error) {
        // Lost a race with a concurrent registration for the same email.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw emailTaken();
        }
        throw error;
      }
      return startSession(user, meta);
    },

    async login(
      input: { email: string; password: string },
      meta: ClientMeta,
    ): Promise<IssuedSession> {
      const found = await prisma.user.findUnique({
        where: { email: input.email },
        select: { ...userSelect, passwordHash: true },
      });
      if (!found) {
        await verifyPassword(await getDummyHash(), input.password);
        throw invalidCredentials();
      }
      const { passwordHash, ...user } = found;
      if (!(await verifyPassword(passwordHash, input.password))) {
        throw invalidCredentials();
      }
      if (passwordNeedsRehash(passwordHash)) {
        await prisma.user.update({
          where: { id: user.id },
          data: { passwordHash: await hashPassword(input.password) },
        });
      }
      // Housekeeping: expired sessions can no longer be used or reused.
      await prisma.session.deleteMany({
        where: { userId: user.id, expiresAt: { lt: new Date() } },
      });
      return startSession(user, meta);
    },

    /**
     * Rotates a refresh token: the presented token is revoked and replaced.
     * Presenting an already-rotated token (outside the grace window) means it
     * was copied, so the whole family is revoked and both parties must sign in.
     */
    async refresh(refreshToken: string | undefined, meta: ClientMeta): Promise<IssuedSession> {
      if (!refreshToken) throw invalidSession();
      const now = new Date();
      const session = await prisma.session.findUnique({
        where: { tokenHash: hashToken(refreshToken) },
        include: { user: { select: userSelect } },
      });
      if (!session) throw invalidSession();

      if (session.revokedAt) {
        const benignRace =
          session.replacedById !== null &&
          now.getTime() - session.revokedAt.getTime() < REFRESH_REUSE_GRACE_MS;
        if (!benignRace) {
          await revokeFamily(session.familyId, now);
          logger.warn(
            { userId: session.userId, familyId: session.familyId },
            'Refresh token reuse detected; session family revoked',
          );
        }
        throw invalidSession();
      }
      if (session.expiresAt <= now) throw invalidSession();

      const refresh = newRefreshToken(now);
      await prisma.$transaction(async (tx) => {
        const next = await tx.session.create({
          data: {
            userId: session.userId,
            familyId: session.familyId,
            tokenHash: refresh.tokenHash,
            expiresAt: refresh.expiresAt,
            ...sessionMeta(meta),
          },
          select: { id: true },
        });
        // Conditional update: of two concurrent refreshes only one can claim the row.
        const claimed = await tx.session.updateMany({
          where: { id: session.id, revokedAt: null },
          data: { revokedAt: now, replacedById: next.id },
        });
        if (claimed.count !== 1) throw invalidSession();
      });
      return issue(session.user, session.familyId, refresh, now);
    },

    /** Revokes the session family of the given refresh token. Idempotent. */
    async logout(refreshToken: string | undefined): Promise<void> {
      if (!refreshToken) return;
      const session = await prisma.session.findUnique({
        where: { tokenHash: hashToken(refreshToken) },
        select: { familyId: true },
      });
      if (session) await revokeFamily(session.familyId);
    },

    /**
     * Validates an access token and confirms its session family is still live,
     * so sign-out and password resets take effect immediately.
     */
    async authenticate(accessToken: string): Promise<AuthContext | null> {
      const claims = await verifyAccessToken(accessToken, env.JWT_ACCESS_SECRET);
      if (!claims) return null;
      const live = await prisma.session.findFirst({
        where: {
          familyId: claims.sessionFamilyId,
          userId: claims.userId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      });
      return live ? claims : null;
    },

    async getUser(userId: string): Promise<AuthUser> {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: userSelect });
      if (!user) throw invalidSession();
      return toAuthUser(user);
    },

    /**
     * Creates a single-use reset token and emails a link. Responds identically
     * whether or not the account exists; the email is sent in the background
     * so response timing does not reveal it either.
     */
    async requestPasswordReset(email: string): Promise<void> {
      const user = await prisma.user.findUnique({
        where: { email },
        select: { id: true, email: true, name: true },
      });
      if (!user) return;

      const now = new Date();
      const token = generateOpaqueToken();
      await prisma.$transaction([
        // Only the newest link works.
        prisma.passwordResetToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: now },
        }),
        prisma.passwordResetToken.create({
          data: {
            userId: user.id,
            tokenHash: hashToken(token),
            expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MS),
          },
        }),
      ]);

      // The token goes in the URL fragment, which browsers never send to servers
      // or leak via Referer, keeping it out of access logs.
      const link = `${env.WEB_ORIGIN}/reset-password#token=${token}`;
      const minutes = PASSWORD_RESET_TTL_MS / 60_000;
      mailer
        .send({
          to: user.email,
          subject: 'Reset your DevFlow password',
          text: [
            `Hi ${user.name},`,
            '',
            'Someone asked to reset the password for your DevFlow account.',
            `Open this link within ${minutes} minutes to choose a new one:`,
            '',
            link,
            '',
            'If it was not you, ignore this email; your password stays the same.',
          ].join('\n'),
        })
        .catch((err: unknown) => {
          logger.error({ err, userId: user.id }, 'Failed to send password reset email');
        });
    },

    /** Sets a new password, consumes the token and signs out every session. */
    async resetPassword(input: { token: string; password: string }): Promise<void> {
      const tokenHash = hashToken(input.token);
      const now = new Date();
      const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
      if (!record || record.usedAt || record.expiresAt <= now) throw invalidResetToken();

      const passwordHash = await hashPassword(input.password);
      await prisma.$transaction(async (tx) => {
        const consumed = await tx.passwordResetToken.updateMany({
          where: { id: record.id, usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now },
        });
        if (consumed.count !== 1) throw invalidResetToken();
        await tx.user.update({ where: { id: record.userId }, data: { passwordHash } });
        await tx.passwordResetToken.updateMany({
          where: { userId: record.userId, usedAt: null },
          data: { usedAt: now },
        });
        await tx.session.updateMany({
          where: { userId: record.userId, revokedAt: null },
          data: { revokedAt: now },
        });
      });
      realtime.disconnectUser(record.userId);
    },
  };
}
