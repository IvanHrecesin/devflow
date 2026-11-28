import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type {
  ClientToServerEvents,
  ServerEventName,
  ServerEventPayload,
  ServerToClientEvents,
  SubscribeAck,
} from '@devflow/shared';
import type { Express } from 'express';
import { io as connect, type Socket } from 'socket.io-client';
import { createApp, type AppDeps } from '../../src/app.js';
import { createSocketServer } from '../../src/realtime/socket-server.js';
import { createTestDeps } from './app.js';

export type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface RunningServer {
  app: Express;
  url: string;
  close(): Promise<void>;
}

/** The real app plus Socket.IO on an ephemeral local port. */
export async function startServer(overrides: Partial<AppDeps> = {}): Promise<RunningServer> {
  const deps = createTestDeps(overrides);
  const app = createApp(deps);
  const http = createServer(app);
  const io = createSocketServer(http, deps);
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const { port } = http.address() as AddressInfo;
  return {
    app,
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => void io.close(() => resolve())),
  };
}

const sockets = new Set<ClientSocket>();

export function connectSocket(url: string, token: string | undefined): Promise<ClientSocket> {
  const socket: ClientSocket = connect(url, {
    auth: token === undefined ? {} : { token },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  sockets.add(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (error) => {
      socket.close();
      reject(error);
    });
  });
}

export function closeAllSockets(): void {
  for (const socket of sockets) socket.close();
  sockets.clear();
}

export function subscribe(socket: ClientSocket, workspaceId: string): Promise<SubscribeAck> {
  return socket.timeout(2000).emitWithAck('workspace:subscribe', { workspaceId });
}

/** Resolves with the next `event` (optionally matching `filter`), or rejects after `ms`. */
export function nextEvent<E extends ServerEventName>(
  socket: ClientSocket,
  event: E,
  ms = 2000,
): Promise<ServerEventPayload<E>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler as never);
      reject(new Error(`timed out waiting for ${event}`));
    }, ms);
    const handler = (payload: ServerEventPayload<E>) => {
      clearTimeout(timer);
      socket.off(event, handler as never);
      resolve(payload);
    };
    socket.on(event, handler as never);
  });
}

/** Collects every `event` the socket receives, for asserting on absence. */
export function record<E extends ServerEventName>(socket: ClientSocket, event: E) {
  const received: ServerEventPayload<E>[] = [];
  socket.on(event, ((payload: ServerEventPayload<E>) => received.push(payload)) as never);
  return received;
}

export function waitForDisconnect(socket: ClientSocket, ms = 3000): Promise<string> {
  return new Promise((resolve, reject) => {
    if (socket.disconnected) {
      resolve('already disconnected');
      return;
    }
    const timer = setTimeout(() => reject(new Error('socket stayed connected')), ms);
    socket.once('disconnect', (reason) => {
      clearTimeout(timer);
      resolve(reason);
    });
  });
}

export const settle = (ms = 200) => new Promise((resolve) => setTimeout(resolve, ms));
