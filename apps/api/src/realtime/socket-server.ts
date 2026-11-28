import type { Server as HttpServer } from 'node:http';
import type { ClientToServerEvents, ServerToClientEvents } from '@devflow/shared';
import { Server } from 'socket.io';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { createAuthService } from '../modules/auth/auth.service.js';
import { rooms, type SocketIoServer } from './hub.js';

interface SocketData {
  userId: string;
  sessionFamilyId: string;
}

const subscribeInput = z.object({ workspaceId: z.uuid() });

/**
 * Socket.IO on the API's HTTP server, at /socket.io.
 *
 * - Clients authenticate with the same access token as the REST API
 *   (`io({ auth: { token } })`); the session must still be live.
 * - A socket is disconnected when its token expires (after `session.expired`),
 *   so a revoked user cannot keep listening; the client reconnects with a
 *   fresh token.
 * - Workspace events are delivered only after `workspace:subscribe`, which
 *   checks membership. Removal and deletion take sockets out of the room.
 */
export function createSocketServer(httpServer: HttpServer, deps: AppDeps): SocketIoServer {
  const { env, prisma, logger } = deps;
  const auth = createAuthService(deps);

  const io = new Server<ClientToServerEvents, ServerToClientEvents, object, SocketData>(
    httpServer,
    {
      cors: { origin: env.WEB_ORIGIN, credentials: false },
      maxHttpBufferSize: 16 * 1024, // clients only send small control messages
      serveClient: false,
    },
  );

  io.use((socket, next) => {
    const token: unknown = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
    if (typeof token !== 'string' || token.length === 0) {
      next(new Error('UNAUTHORIZED'));
      return;
    }
    auth
      .authenticate(token)
      .then((context) => {
        if (!context) {
          next(new Error('UNAUTHORIZED'));
          return;
        }
        socket.data.userId = context.userId;
        socket.data.sessionFamilyId = context.sessionFamilyId;
        const msLeft = context.expiresAt.getTime() - Date.now();
        const timer = setTimeout(
          () => {
            socket.emit('session.expired');
            socket.disconnect(true);
          },
          Math.max(msLeft, 0),
        );
        timer.unref();
        socket.once('disconnect', () => clearTimeout(timer));
        next();
      })
      .catch((err: unknown) => {
        logger.error({ err }, 'Socket authentication failed');
        next(new Error('UNAVAILABLE'));
      });
  });

  io.on('connection', (socket) => {
    const { userId, sessionFamilyId } = socket.data;
    void socket.join([rooms.user(userId), rooms.session(sessionFamilyId)]);

    socket.on('workspace:subscribe', (input, ack) => {
      const respond = typeof ack === 'function' ? ack : () => undefined;
      const parsed = subscribeInput.safeParse(input);
      if (!parsed.success) {
        respond({ ok: false, error: { code: 'BAD_REQUEST' } });
        return;
      }
      const { workspaceId } = parsed.data;
      prisma.workspaceMember
        .findUnique({
          where: { workspaceId_userId: { workspaceId, userId } },
          select: { id: true },
        })
        .then(async (member) => {
          if (!member) {
            respond({ ok: false, error: { code: 'NOT_FOUND' } });
            return;
          }
          await socket.join(rooms.workspace(workspaceId));
          respond({ ok: true });
        })
        .catch((err: unknown) => {
          logger.error({ err }, 'Workspace subscription failed');
          respond({ ok: false, error: { code: 'NOT_FOUND' } });
        });
    });

    socket.on('workspace:unsubscribe', (input) => {
      const parsed = subscribeInput.safeParse(input);
      if (parsed.success) void socket.leave(rooms.workspace(parsed.data.workspaceId));
    });
  });

  deps.realtime.bind(io);
  return io;
}
