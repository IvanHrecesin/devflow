import type { ServerToClientEvents } from '@devflow/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { queryKeys } from '../../lib/query-keys';
import { getSocket } from '../../lib/realtime';
import { sessionStore } from '../../lib/api/session';
import { bumpCommentCount } from '../tasks/collab-api';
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

    // Figures and result lists that any task change can affect.
    const refreshDerived = () => {
      void client.invalidateQueries({ queryKey: queryKeys.dashboards(workspaceId) });
      void client.invalidateQueries({ queryKey: ['workspace', workspaceId, 'search'] });
    };

    const onTask: ServerToClientEvents['task.updated'] = (event) => {
      if (event.workspaceId !== workspaceId) return;
      refreshDerived();
      // A local drag is in flight: its own response will settle the board.
      if (client.isMutating({ mutationKey: moveMutationKey(workspaceId) }) > 0) return;
      syncTask(client, workspaceId, event.task);
      void client.invalidateQueries({ queryKey: queryKeys.task(workspaceId, event.task.id) });
    };
    const onTaskDeleted: ServerToClientEvents['task.deleted'] = (event) => {
      if (event.workspaceId === workspaceId) {
        dropTask(client, workspaceId, event.projectId, event.taskId);
        refreshDerived();
      }
    };
    const onComment = (
      event: { workspaceId: string; actorId: string; taskId: string },
      delta: number,
    ) => {
      if (event.workspaceId !== workspaceId) return;
      void client.invalidateQueries({ queryKey: queryKeys.comments(workspaceId, event.taskId) });
      void client.invalidateQueries({
        queryKey: queryKeys.taskActivity(workspaceId, event.taskId),
      });
      // Our own comment already adjusted the count when the request succeeded.
      if (delta !== 0 && event.actorId !== sessionStore.get()?.user.id) {
        bumpCommentCount(client, workspaceId, event.taskId, delta);
      }
    };
    const onCommentCreated: ServerToClientEvents['comment.created'] = (e) =>
      onComment({ ...e, taskId: e.comment.taskId }, 1);
    const onCommentUpdated: ServerToClientEvents['comment.updated'] = (e) =>
      onComment({ ...e, taskId: e.comment.taskId }, 0);
    const onCommentDeleted: ServerToClientEvents['comment.deleted'] = (e) => onComment(e, -1);
    const onAttachment = (event: { workspaceId: string; taskId: string }) => {
      if (event.workspaceId !== workspaceId) return;
      void client.invalidateQueries({ queryKey: queryKeys.attachments(workspaceId, event.taskId) });
      void client.invalidateQueries({
        queryKey: queryKeys.taskActivity(workspaceId, event.taskId),
      });
    };
    const onAttachmentCreated: ServerToClientEvents['attachment.created'] = (e) =>
      onAttachment({ workspaceId: e.workspaceId, taskId: e.attachment.taskId });
    const onAttachmentDeleted: ServerToClientEvents['attachment.deleted'] = (e) => onAttachment(e);
    const onNotification: ServerToClientEvents['notification.created'] = () => {
      void client.invalidateQueries({ queryKey: queryKeys.notifications });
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
    socket.on('comment.created', onCommentCreated);
    socket.on('comment.updated', onCommentUpdated);
    socket.on('comment.deleted', onCommentDeleted);
    socket.on('attachment.created', onAttachmentCreated);
    socket.on('attachment.deleted', onAttachmentDeleted);
    socket.on('notification.created', onNotification);
    if (socket.connected) subscribe();
    else socket.connect();

    return () => {
      socket.off('connect', subscribe);
      socket.off('task.created', onTask);
      socket.off('task.updated', onTask);
      socket.off('task.deleted', onTaskDeleted);
      socket.off('project.changed', onProjectChanged);
      socket.off('workspace.access-revoked', onRevoked);
      socket.off('comment.created', onCommentCreated);
      socket.off('comment.updated', onCommentUpdated);
      socket.off('comment.deleted', onCommentDeleted);
      socket.off('attachment.created', onAttachmentCreated);
      socket.off('attachment.deleted', onAttachmentDeleted);
      socket.off('notification.created', onNotification);
      if (socket.connected) socket.emit('workspace:unsubscribe', { workspaceId });
    };
  }, [client, navigate, workspaceId]);
}
