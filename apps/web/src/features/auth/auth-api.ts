import type {
  AuthSessionResponse,
  LoginInput,
  PasswordResetConfirmInput,
  RegisterInput,
} from '@devflow/shared';
import { api } from '../../lib/api/client';
import { broadcast, sessionFromResponse, sessionStore } from '../../lib/api/session';

async function startSession(path: string, body: unknown) {
  const response = await api<AuthSessionResponse>(path, { method: 'POST', body, auth: false });
  sessionStore.set(sessionFromResponse(response));
  broadcast('signed-in');
  return response.user;
}

export const authApi = {
  login: (input: LoginInput) => startSession('/api/auth/login', input),
  register: (input: RegisterInput) => startSession('/api/auth/register', input),

  /** Ends this session on the server; clears local state even if that fails. */
  async logout(): Promise<void> {
    try {
      await api('/api/auth/logout', { method: 'POST', auth: false });
    } finally {
      sessionStore.set(null);
      broadcast('signed-out');
    }
  },

  requestPasswordReset: (email: string) =>
    api<void>('/api/auth/password-reset/request', {
      method: 'POST',
      body: { email },
      auth: false,
    }),

  confirmPasswordReset: (input: PasswordResetConfirmInput) =>
    api<void>('/api/auth/password-reset/confirm', { method: 'POST', body: input, auth: false }),
};
