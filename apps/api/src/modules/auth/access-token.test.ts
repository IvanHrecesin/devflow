import { SignJWT, UnsecuredJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { signAccessToken, verifyAccessToken } from './access-token.js';

const secret = 'unit-test-secret-that-is-at-least-32-chars';
const config = { secret, ttlSeconds: 900 };
const claims = {
  userId: '01936f6e-7b1a-7c00-8000-000000000001',
  sessionFamilyId: '0f8fad5b-d9cb-469f-a165-70867728950e',
};

describe('access tokens', () => {
  it('round-trips the claims', async () => {
    const token = await signAccessToken(claims, config);
    const verified = await verifyAccessToken(token, secret);
    expect(verified).toMatchObject(claims);
    const ttlMs = (verified?.expiresAt.getTime() ?? 0) - Date.now();
    expect(ttlMs).toBeGreaterThan(890_000);
    expect(ttlMs).toBeLessThanOrEqual(900_000);
  });

  it('rejects an expired token', async () => {
    const issued = new Date(Date.now() - 901_000 - 5_000);
    const token = await signAccessToken(claims, config, issued);
    await expect(verifyAccessToken(token, secret)).resolves.toBeNull();
  });

  it('rejects a token signed with another secret', async () => {
    const token = await signAccessToken(claims, { ...config, secret: `${secret}-other` });
    await expect(verifyAccessToken(token, secret)).resolves.toBeNull();
  });

  it('rejects a tampered payload', async () => {
    const [header, , signature] = (await signAccessToken(claims, config)).split('.');
    const forged = Buffer.from(JSON.stringify({ sub: 'someone-else', sid: 'x' })).toString(
      'base64url',
    );
    await expect(verifyAccessToken(`${header}.${forged}.${signature}`, secret)).resolves.toBeNull();
  });

  it('rejects unsigned (alg: none) tokens', async () => {
    const token = new UnsecuredJWT({ sid: claims.sessionFamilyId })
      .setSubject(claims.userId)
      .setIssuer('devflow-api')
      .setAudience('devflow-web')
      .setExpirationTime('15m')
      .encode();
    await expect(verifyAccessToken(token, secret)).resolves.toBeNull();
  });

  it('rejects a token for another audience', async () => {
    const token = await new SignJWT({ sid: claims.sessionFamilyId })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.userId)
      .setIssuer('devflow-api')
      .setAudience('some-other-app')
      .setExpirationTime('15m')
      .sign(new TextEncoder().encode(secret));
    await expect(verifyAccessToken(token, secret)).resolves.toBeNull();
  });

  it('rejects garbage', async () => {
    await expect(verifyAccessToken('not.a.jwt', secret)).resolves.toBeNull();
  });
});
