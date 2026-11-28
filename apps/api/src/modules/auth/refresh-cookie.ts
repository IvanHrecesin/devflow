import type { CookieOptions, Request, Response } from 'express';

export const REFRESH_COOKIE_NAME = 'devflow_refresh';

/** Sent only to the auth endpoints that need it, never to the rest of the API. */
export const REFRESH_COOKIE_PATH = '/api/auth';

/**
 * httpOnly keeps the token away from page scripts; SameSite=Strict keeps it off
 * cross-site requests. Secure is enabled whenever the web app is served over
 * HTTPS (always in production); it is off for http://localhost because some
 * browsers drop Secure cookies on plain-HTTP origins.
 */
export function refreshCookieOptions(webOrigin: string): CookieOptions {
  return {
    httpOnly: true,
    secure: new URL(webOrigin).protocol === 'https:',
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
  };
}

export function setRefreshCookie(res: Response, webOrigin: string, token: string, expires: Date) {
  res.cookie(REFRESH_COOKIE_NAME, token, { ...refreshCookieOptions(webOrigin), expires });
}

export function clearRefreshCookie(res: Response, webOrigin: string) {
  res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions(webOrigin));
}

export function readRefreshCookie(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[REFRESH_COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
