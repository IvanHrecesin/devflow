import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { refreshSession, sessionStore } from '../../lib/api/session';
import { FullPageSpinner } from '../../components/ui/Spinner';

/**
 * Restores the session from the refresh cookie before rendering the app,
 * and drops all cached server data whenever the user signs out, so the next
 * person on this browser never sees the previous one's workspaces.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const queryClient = useQueryClient();
  const previousUser = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void refreshSession().finally(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () =>
      sessionStore.subscribe((session) => {
        const userId = session?.user.id ?? null;
        if (previousUser.current && previousUser.current !== userId) queryClient.clear();
        previousUser.current = userId;
      }),
    [queryClient],
  );

  if (!ready) return <FullPageSpinner label="Loading DevFlow" />;
  return children;
}
