import { createHash, randomBytes } from 'node:crypto';

/** A 256-bit random, URL-safe token for refresh and password-reset links. */
export function generateOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * SHA-256 hex digest. Opaque tokens are stored only as hashes, so a database
 * leak does not hand out usable sessions. A fast hash is fine here because the
 * tokens are high-entropy random values, not passwords.
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
