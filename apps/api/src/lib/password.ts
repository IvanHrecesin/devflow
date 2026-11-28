import argon2 from 'argon2';

/**
 * Argon2id with the OWASP-recommended baseline (19 MiB memory, 2 iterations,
 * 1 lane). Parameters are encoded in each hash, so they can be raised later
 * and old hashes upgraded on next login via `passwordNeedsRehash`.
 */
const HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, HASH_OPTIONS);
}

/** Returns false (never throws) for a wrong password or a malformed hash. */
export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export function passwordNeedsRehash(hash: string): boolean {
  return argon2.needsRehash(hash, HASH_OPTIONS);
}
