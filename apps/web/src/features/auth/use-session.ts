import { useSyncExternalStore } from 'react';
import { sessionStore, type Session } from '../../lib/api/session';

/** The current session (null when signed out). Re-renders on sign-in/out and refresh. */
export function useSession(): Session | null {
  return useSyncExternalStore(sessionStore.subscribe, sessionStore.get, sessionStore.get);
}
