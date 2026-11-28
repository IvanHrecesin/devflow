import type { WorkspaceSummary } from '@devflow/shared';
import { createContext, useContext } from 'react';

export const CurrentWorkspaceContext = createContext<WorkspaceSummary | null>(null);

/** The workspace from the URL (`/w/:slug`), including the caller's role in it. */
export function useCurrentWorkspace(): WorkspaceSummary {
  const workspace = useContext(CurrentWorkspaceContext);
  if (!workspace) throw new Error('useCurrentWorkspace() used outside a workspace route');
  return workspace;
}
