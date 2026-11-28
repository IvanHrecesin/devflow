import type {
  ClientToServerEvents,
  ServerEventName,
  ServerEventPayload,
  ServerToClientEvents,
} from '@devflow/shared';
import type { Server } from 'socket.io';

export type SocketIoServer = Server<ClientToServerEvents, ServerToClientEvents>;

export const rooms = {
  user: (userId: string) => `user:${userId}`,
  session: (familyId: string) => `session:${familyId}`,
  workspace: (workspaceId: string) => `workspace:${workspaceId}`,
};

/**
 * The one way services push real-time events. Call it only after the
 * database transaction has committed, so clients never see a change that
 * was rolled back.
 *
 * Until a Socket.IO server is bound (tests, scripts), every call is a no-op.
 * With several API instances, add the Socket.IO Redis adapter so emits
 * reach sockets connected to other instances.
 */
export interface RealtimeHub {
  bind(io: SocketIoServer): void;
  toWorkspace<E extends ServerEventName>(
    workspaceId: string,
    event: E,
    payload: ServerEventPayload<E>,
  ): void;
  toUsers<E extends ServerEventName>(
    userIds: readonly string[],
    event: E,
    payload: ServerEventPayload<E>,
  ): void;
  /** Stops a removed member's sockets from receiving the workspace's events. */
  revokeWorkspaceAccess(userId: string, workspaceId: string): void;
  /** For a deleted workspace: tell everyone, then empty the room. */
  closeWorkspace(workspaceId: string): void;
  /** Signed out (or session revoked): drop that session's sockets. */
  disconnectSession(familyId: string): void;
  /** Password reset: drop all of the user's sockets. */
  disconnectUser(userId: string): void;
}

export function createRealtimeHub(): RealtimeHub {
  let io: SocketIoServer | undefined;

  function emit<E extends ServerEventName>(room: string, event: E, payload: ServerEventPayload<E>) {
    const args = [payload] as Parameters<ServerToClientEvents[E]>;
    io?.to(room).emit(event, ...args);
  }

  return {
    bind(server) {
      io = server;
    },
    toWorkspace(workspaceId, event, payload) {
      emit(rooms.workspace(workspaceId), event, payload);
    },
    toUsers(userIds, event, payload) {
      for (const userId of new Set(userIds)) emit(rooms.user(userId), event, payload);
    },
    revokeWorkspaceAccess(userId, workspaceId) {
      io?.in(rooms.user(userId)).socketsLeave(rooms.workspace(workspaceId));
      emit(rooms.user(userId), 'workspace.access-revoked', { workspaceId });
    },
    closeWorkspace(workspaceId) {
      emit(rooms.workspace(workspaceId), 'workspace.access-revoked', { workspaceId });
      io?.in(rooms.workspace(workspaceId)).socketsLeave(rooms.workspace(workspaceId));
    },
    disconnectSession(familyId) {
      io?.in(rooms.session(familyId)).disconnectSockets(true);
    },
    disconnectUser(userId) {
      io?.in(rooms.user(userId)).disconnectSockets(true);
    },
  };
}
