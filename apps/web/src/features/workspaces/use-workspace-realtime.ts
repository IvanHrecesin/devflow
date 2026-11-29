import type { ServerToClientEvents } from '@devflow/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { queryKeys } from '../../lib/query-keys';
import { getSocket } from '../../lib/realtime';
import { dropTask, moveMutationKey, syncTask } from '../tasks/tasks-api';

/**
 * Keeps cached workspace data live: subscribes to the workspace's events
 * and patches or invalidates the matching queries. After a reconnect,
 * everything is refetched because events may have been missed.
 */
export function useWorkspaceRealtime(workspaceId: string) {
  const client = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    const socket = getSocket();
    let connectedBefore = false;

    const subscribe = () => {
      socket.emit('workspace:subscribe', { workspaceId }, () => undefined);
      if (connectedBefore) {
        void client.invalidateQueries({ queryKey: queryKeys.workspace(workspaceId) });
      }
      connectedBefore = true;
    };

    const onTask: ServerToClientEvents['task.updated'] = (event) => {
      if (event.workspaceId !== workspaceId) return;
      // A local drag is in flight: its own response will settle the board.
      if (client.isMutating({ mutationKey: moveMutationKey(workspaceId) }) > 0) return;
      syncTask(client, workspaceId, event.task);
      void client.invalidateQueries({ queryKey: queryKeys.task(workspaceId, event.task.id) });
    };
    const onTaskDeleted: ServerToClientEvents['task.deleted'] = (event) => {
      if (event.workspaceId === workspaceId) {
        dropTask(client, workspaceId, event.projectId, event.taskId);
      }
    };
    const onProjectChanged: ServerToClientEvents['project.changed'] = (event) => {
      if (event.workspaceId === workspaceId) {
        void client.invalidateQueries({ queryKey: queryKeys.projects(workspaceId) });
      }
    };
    const onRevoked: ServerToClientEvents['workspace.access-revoked'] = (event) => {
      void client.invalidateQueries({ queryKey: queryKeys.workspaces });
      if (event.workspaceId === workspaceId) void navigate('/', { replace: true });
    };

    socket.on('connect', subscribe);
    socket.on('task.created', onTask);
    socket.on('task.updated', onTask);
    socket.on('task.deleted', onTaskDeleted);
    socket.on('project.changed', onProjectChanged);
    socket.on('workspace.access-revoked', onRevoked);
    if (socket.connected) subscribe();
    else socket.connect();

    return () => {
      socket.off('connect', subscribe);
      socket.off('task.created', onTask);
      socket.off('task.updated', onTask);
      socket.off('task.deleted', onTaskDeleted);
      socket.off('project.changed', onProjectChanged);
      socket.off('workspace.access-revoked', onRevoked);
      if (socket.connected) socket.emit('workspace:unsubscribe', { workspaceId });
    };
  }, [client, navigate, workspaceId]);
}
