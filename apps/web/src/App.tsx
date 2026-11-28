import type { HealthResponse } from '@devflow/shared';
import { useEffect, useState } from 'react';

type ApiState =
  { kind: 'loading' } | { kind: 'ok'; data: HealthResponse } | { kind: 'error'; message: string };

/**
 * Milestone 1 scaffold page: confirms the web app, Tailwind, the shared package
 * and the dev proxy to the API are wired together. Replaced by the app shell later.
 */
export function App() {
  const [api, setApi] = useState<ApiState>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setApi({ kind: 'ok', data: (await res.json()) as HealthResponse });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setApi({
          kind: 'error',
          message: error instanceof Error ? error.message : 'Unknown error',
        });
      });
    return () => controller.abort();
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-50 p-4 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <div className="w-full max-w-sm rounded-lg border border-neutral-200 bg-white p-6 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
        <h1 className="text-lg font-semibold tracking-tight">DevFlow</h1>
        <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">Development scaffold</p>
        <p className="mt-4 flex items-center gap-2 text-sm" role="status" aria-live="polite">
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${
              api.kind === 'ok'
                ? 'bg-emerald-500'
                : api.kind === 'error'
                  ? 'bg-red-500'
                  : 'bg-neutral-400'
            }`}
          />
          {api.kind === 'loading' && 'Checking API…'}
          {api.kind === 'ok' && `API healthy · up ${api.data.uptimeSeconds}s`}
          {api.kind === 'error' && `API unreachable (${api.message})`}
        </p>
      </div>
    </main>
  );
}
