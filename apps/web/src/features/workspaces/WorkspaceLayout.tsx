import { useEffect } from 'react';
import { Link, Outlet, useParams } from 'react-router';
import { ErrorState } from '../../components/ErrorState';
import { Logo } from '../../components/Logo';
import { FullPageSpinner } from '../../components/ui/Spinner';
import { AppShell } from '../../layouts/AppShell';
import { local, STORAGE_KEYS } from '../../lib/storage';
import { linkClass } from '../../lib/styles';
import { CurrentWorkspaceContext } from './current-workspace';
import { useWorkspaceRealtime } from './use-workspace-realtime';
import { useWorkspaces } from './workspaces-api';

/**
 * `/w/:slug/*`: resolves the slug against the caller's own workspaces.
 * The API checks membership on every request anyway; this only decides
 * what to render.
 */
export function WorkspaceLayout() {
  const { slug } = useParams();
  const workspaces = useWorkspaces();
  const workspace = workspaces.data?.find((w) => w.slug === slug);

  useEffect(() => {
    if (workspace) local.set(STORAGE_KEYS.lastWorkspace, workspace.slug);
  }, [workspace]);

  if (workspaces.isPending) return <FullPageSpinner label="Loading workspace" />;
  if (workspaces.isError) {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <ErrorState error={workspaces.error} onRetry={() => void workspaces.refetch()} />
      </main>
    );
  }
  if (!workspace) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center px-4 text-center">
        <Logo className="mb-8" />
        <h1 className="text-xl font-semibold tracking-tight">Workspace not found</h1>
        <p className="mt-2 max-w-sm text-sm text-neutral-500 dark:text-neutral-400">
          It doesn&apos;t exist, or you are not a member of it.
        </p>
        <Link to="/" className={`mt-6 text-sm ${linkClass}`}>
          Go to your workspaces
        </Link>
      </main>
    );
  }

  return (
    <CurrentWorkspaceContext.Provider value={workspace}>
      <RealtimeSync workspaceId={workspace.id} />
      <AppShell>
        <Outlet />
      </AppShell>
    </CurrentWorkspaceContext.Provider>
  );
}

/** Live updates for the open workspace (a component so the hook runs only once resolved). */
function RealtimeSync({ workspaceId }: { workspaceId: string }) {
  useWorkspaceRealtime(workspaceId);
  return null;
}
