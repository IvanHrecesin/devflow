import { Navigate, useParams } from 'react-router';
import { ErrorState } from '../../components/ErrorState';
import { LoadingBlock } from '../../components/ui/Spinner';
import { useCurrentWorkspace } from '../workspaces/current-workspace';
import { useTask } from './tasks-api';

/**
 * `/w/:slug/tasks/:taskId`: a stable link to a task (used by notifications
 * and search) that opens it on its project's board.
 */
export function TaskRedirect() {
  const { taskId = '' } = useParams();
  const workspace = useCurrentWorkspace();
  const task = useTask(workspace.id, taskId);

  if (task.isPending) return <LoadingBlock label="Opening task" />;
  if (task.isError) {
    return <ErrorState error={task.error} title="This task is not available" />;
  }
  return (
    <Navigate
      to={`/w/${workspace.slug}/projects/${task.data.projectId}?task=${task.data.id}`}
      replace
    />
  );
}
