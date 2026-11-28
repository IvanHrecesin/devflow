import type { AuthSessionResponse, AuthUser } from '@devflow/shared';

export interface Session {
  accessToken: string;
  /** Epoch ms when the access token expires. */
  expiresAt: number;
  user: AuthUser;
}

type Listener = (session: Session | null) => void;

/** Refresh this long before the access token expires. */
const REFRESH_LEAD_MS = 60_000;
/** One retry covers the benign race where another tab rotated the cookie first. */
const REFRESH_RETRY_DELAY_MS = 300;

let current: Session | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let inFlight: Promise<Session | null> | null = null;
const listeners = new Set<Listener>();

const channel: BroadcastChannel | null =
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('devflow-auth');
// In Node (tests) an open channel would keep the process alive.
(channel as { unref?: () => void } | null)?.unref?.();

function schedule(session: Session | null) {
  clearTimeout(refreshTimer);
  if (!session) return;
  const delay = Math.max(session.expiresAt - Date.now() - REFRESH_LEAD_MS, 5_000);
  refreshTimer = setTimeout(() => void refreshSession(), delay);
}

/**
 * The access token lives only in memory; the refresh token is an httpOnly
 * cookie the browser sends to /api/auth. Reloading the page restores the
 * session through `refreshSession()`.
 */
export const sessionStore = {
  get: (): Session | null => current,
  set: (session: Session | null): void => {
    current = session;
    schedule(session);
    for (const listener of listeners) listener(session);
  },
  subscribe: (listener: Listener): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function sessionFromResponse(body: AuthSessionResponse): Session {
  return {
    accessToken: body.accessToken,
    expiresAt: Date.now() + body.expiresIn * 1000,
    user: body.user,
  };
}

/** Tell other tabs, so they follow a sign-in or sign-out made here. */
export function broadcast(event: 'signed-in' | 'signed-out'): void {
  channel?.postMessage(event);
}

/**
 * Exchanges the refresh cookie for a new access token. Concurrent callers
 * share one request. Resolves to null (and clears the session) when the
 * cookie is missing, expired or revoked.
 */
export function refreshSession(): Promise<Session | null> {
  inFlight ??= (async () => {
    // The retry is for another tab having just rotated the shared cookie,
    // which can only happen while a session exists (not on first load).
    const attempts = current ? 2 : 1;
    try {
      for (let attempt = 0; attempt < attempts; attempt++) {
        let res: Response;
        try {
          res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' });
        } catch {
          // Offline: keep whatever session we have; requests will fail visibly.
          return current;
        }
        if (res.ok) {
          const session = sessionFromResponse((await res.json()) as AuthSessionResponse);
          sessionStore.set(session);
          return session;
        }
        if (res.status !== 401 || attempt === attempts - 1) break;
        await new Promise((resolve) => setTimeout(resolve, REFRESH_RETRY_DELAY_MS));
      }
      sessionStore.set(null);
      return null;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

channel?.addEventListener('message', (event: MessageEvent) => {
  if (event.data === 'signed-out') sessionStore.set(null);
  if (event.data === 'signed-in' && !current) void refreshSession();
});
