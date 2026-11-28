import type { AuthSessionResponse } from '@devflow/shared';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import { REFRESH_COOKIE_NAME } from '../../src/modules/auth/refresh-cookie.js';
import { TEST_WEB_ORIGIN } from './app.js';

export const TEST_PASSWORD = 'correct horse battery';

export interface ParsedCookie {
  value: string;
  attributes: Map<string, string>;
}

/** The refresh cookie from a Set-Cookie header, or undefined if not set. */
export function refreshCookieOf(res: Response): ParsedCookie | undefined {
  const header = res.headers['set-cookie'] as unknown;
  const lines = Array.isArray(header) ? (header as string[]) : [];
  const raw = lines.find((line) => line.startsWith(`${REFRESH_COOKIE_NAME}=`));
  if (!raw) return undefined;
  const [pair = '', ...attrs] = raw.split(';').map((part) => part.trim());
  const attributes = new Map(
    attrs.map((attr) => {
      const [key = '', ...rest] = attr.split('=');
      return [key.toLowerCase(), rest.join('=')] as const;
    }),
  );
  return { value: decodeURIComponent(pair.slice(pair.indexOf('=') + 1)), attributes };
}

export function cookieHeader(refreshToken: string): string {
  return `${REFRESH_COOKIE_NAME}=${encodeURIComponent(refreshToken)}`;
}

export interface SignedIn {
  body: AuthSessionResponse;
  accessToken: string;
  refreshToken: string;
}

export function signedIn(res: Response): SignedIn {
  const body = res.body as AuthSessionResponse;
  const cookie = refreshCookieOf(res);
  if (!cookie) throw new Error('expected a refresh cookie');
  return { body, accessToken: body.accessToken, refreshToken: cookie.value };
}

export async function register(
  app: Express,
  input: { email?: string; name?: string; password?: string } = {},
): Promise<SignedIn> {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name: 'Ada Lovelace', email: 'ada@example.com', password: TEST_PASSWORD, ...input })
    .expect(201);
  return signedIn(res);
}

export async function login(
  app: Express,
  email: string,
  password = TEST_PASSWORD,
): Promise<SignedIn> {
  const res = await request(app).post('/api/auth/login').send({ email, password }).expect(200);
  return signedIn(res);
}

/** POST /refresh as the browser sends it: cookie plus Origin. */
export function refresh(app: Express, refreshToken: string) {
  return request(app)
    .post('/api/auth/refresh')
    .set('Origin', TEST_WEB_ORIGIN)
    .set('Cookie', cookieHeader(refreshToken));
}

export function me(app: Express, accessToken: string) {
  return request(app).get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`);
}
