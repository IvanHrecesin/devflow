import { Navigate } from 'react-router';
import { ErrorState } from '../../components/ErrorState';
import { FullPageSpinner } from '../../components/ui/Spinner';
import { local, STORAGE_KEYS } from '../../lib/storage';
import { useWorkspaces } from './workspaces-api';

/** `/`: the last workspace used here, else the first one, else onboarding. */
export function HomeRedirect() {
  const workspaces = useWorkspaces();
  if (workspaces.isPending) return <FullPageSpinner label="Loading your workspaces" />;
  if (workspaces.isError) {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <ErrorState error={workspaces.error} onRetry={() => void workspaces.refetch()} />
      </main>
    );
  }
  const items = workspaces.data;
  if (items.length === 0) return <Navigate to="/new" replace />;
  const last = local.get(STORAGE_KEYS.lastWorkspace);
  const target = items.find((w) => w.slug === last) ?? items[0];
  return <Navigate to={`/w/${target?.slug ?? ''}`} replace />;
}
