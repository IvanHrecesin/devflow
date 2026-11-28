import {
  loginInputSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  registerInputSchema,
  type AuthSessionResponse,
  type MeResponse,
} from '@devflow/shared';
import cookieParser from 'cookie-parser';
import { Router, type Request, type Response } from 'express';
import type { Env } from '../../config/env.js';
import { validateRequest } from '../../lib/validation.js';
import { requireTrustedOrigin } from '../../middleware/require-trusted-origin.js';
import { getAuth, requireAuth } from './auth.middleware.js';
import type { AuthService, ClientMeta, IssuedSession } from './auth.service.js';
import { createAuthRateLimits } from './rate-limits.js';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './refresh-cookie.js';

function clientMeta(req: Request): ClientMeta {
  return { userAgent: req.headers['user-agent'], ipAddress: req.ip };
}

export function authRouter(auth: AuthService, env: Env): Router {
  const router = Router();
  const limits = createAuthRateLimits();
  const trustedOrigin = requireTrustedOrigin(env.WEB_ORIGIN);

  function sendSession(res: Response, status: number, session: IssuedSession) {
    setRefreshCookie(res, env.WEB_ORIGIN, session.refreshToken, session.refreshExpiresAt);
    const body: AuthSessionResponse = {
      user: session.user,
      accessToken: session.accessToken,
      expiresIn: session.expiresIn,
    };
    res.status(status).json(body);
  }

  router.use(limits.general);
  router.use(cookieParser());

  router.post('/register', limits.register, async (req, res) => {
    const { body } = validateRequest(req, { body: registerInputSchema });
    sendSession(res, 201, await auth.register(body, clientMeta(req)));
  });

  router.post('/login', limits.login, async (req, res) => {
    const { body } = validateRequest(req, { body: loginInputSchema });
    sendSession(res, 200, await auth.login(body, clientMeta(req)));
  });

  router.post('/refresh', trustedOrigin, async (req, res) => {
    try {
      sendSession(res, 200, await auth.refresh(readRefreshCookie(req), clientMeta(req)));
    } catch (error) {
      // A dead token should not linger in the browser.
      clearRefreshCookie(res, env.WEB_ORIGIN);
      throw error;
    }
  });

  router.post('/logout', trustedOrigin, async (req, res) => {
    await auth.logout(readRefreshCookie(req));
    clearRefreshCookie(res, env.WEB_ORIGIN);
    res.status(204).end();
  });

  router.get('/me', requireAuth(auth), async (req, res) => {
    const body: MeResponse = { user: await auth.getUser(getAuth(req).userId) };
    res.json(body);
  });

  router.post(
    '/password-reset/request',
    limits.passwordResetPerIp,
    limits.passwordResetPerEmail,
    async (req, res) => {
      const { body } = validateRequest(req, { body: passwordResetRequestSchema });
      await auth.requestPasswordReset(body.email);
      res.status(202).end();
    },
  );

  router.post('/password-reset/confirm', limits.passwordResetConfirm, async (req, res) => {
    const { body } = validateRequest(req, { body: passwordResetConfirmSchema });
    await auth.resetPassword(body);
    res.status(204).end();
  });

  return router;
}
