import type { ClientToServerEvents, ServerToClientEvents } from '@devflow/shared';
import { io, type Socket } from 'socket.io-client';
import { refreshSession, sessionStore } from './api/session';

export type RealtimeSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: RealtimeSocket | null = null;
let reauthAttempts = 0;

/**
 * One Socket.IO connection per tab, authenticated with the current access
 * token (read fresh on every connect). The server disconnects a socket when
 * its token expires or the session ends; we then refresh the session and
 * reconnect, or stay offline if the user has been signed out.
 */
export function getSocket(): RealtimeSocket {
  if (socket) return socket;
  const s: RealtimeSocket = io({
    autoConnect: false,
    transports: ['websocket'],
    auth: (cb) => cb({ token: sessionStore.get()?.accessToken ?? '' }),
  });

  const reauthenticate = () => {
    if (reauthAttempts >= 3) return; // give up quietly; REST calls still work
    reauthAttempts += 1;
    void refreshSession().then((session) => {
      if (session) setTimeout(() => s.connect(), 500 * reauthAttempts);
    });
  };

  s.on('connect', () => {
    reauthAttempts = 0;
  });
  s.on('disconnect', (reason) => {
    // Server-initiated (token expired, signed out elsewhere): no automatic retry.
    if (reason === 'io server disconnect' && sessionStore.get()) reauthenticate();
  });
  s.on('connect_error', (error) => {
    if (error.message === 'UNAUTHORIZED' && sessionStore.get()) reauthenticate();
  });

  sessionStore.subscribe((session) => {
    if (!session) s.disconnect();
  });

  socket = s;
  return s;
}
