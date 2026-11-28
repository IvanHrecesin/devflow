import { jwtVerify, SignJWT } from 'jose';

const ISSUER = 'devflow-api';
const AUDIENCE = 'devflow-web';
const ALGORITHM = 'HS256';

export interface AccessTokenClaims {
  userId: string;
  /** Refresh-token family; signing out revokes it, which also kills this token. */
  sessionFamilyId: string;
}

export interface VerifiedAccessToken extends AccessTokenClaims {
  expiresAt: Date;
}

export interface AccessTokenConfig {
  secret: string;
  ttlSeconds: number;
}

const encoder = new TextEncoder();

export async function signAccessToken(
  claims: AccessTokenClaims,
  config: AccessTokenConfig,
  now = new Date(),
): Promise<string> {
  const issuedAt = Math.floor(now.getTime() / 1000);
  return new SignJWT({ sid: claims.sessionFamilyId })
    .setProtectedHeader({ alg: ALGORITHM, typ: 'JWT' })
    .setSubject(claims.userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + config.ttlSeconds)
    .sign(encoder.encode(config.secret));
}

/**
 * Returns the claims of a valid token, or null for anything else (bad
 * signature, wrong algorithm, expired, wrong issuer/audience, malformed).
 */
export async function verifyAccessToken(
  token: string,
  secret: string,
): Promise<VerifiedAccessToken | null> {
  try {
    const { payload } = await jwtVerify(token, encoder.encode(secret), {
      algorithms: [ALGORITHM],
      issuer: ISSUER,
      audience: AUDIENCE,
      requiredClaims: ['sub', 'exp', 'sid'],
      clockTolerance: 5,
    });
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.sid !== 'string' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }
    return {
      userId: payload.sub,
      sessionFamilyId: payload.sid,
      expiresAt: new Date(payload.exp * 1000),
    };
  } catch {
    return null;
  }
}
