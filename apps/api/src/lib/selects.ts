import type { UserRef } from '@devflow/shared';
import type { Prisma } from './prisma.js';

/** The public fields of a user shown next to tasks, comments and activity. */
export const userRefSelect = { id: true, name: true, avatarUrl: true } as const;

export type UserRefRow = Prisma.UserGetPayload<{ select: typeof userRefSelect }>;

export const toUserRef = (user: UserRefRow): UserRef => ({
  id: user.id,
  name: user.name,
  avatarUrl: user.avatarUrl,
});

export type Tx = Prisma.TransactionClient;
