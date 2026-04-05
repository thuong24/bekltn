import { Server as SocketServer } from 'socket.io';
import { verifyAccessToken } from './jwt';

let io: SocketServer;

// Map userId -> Set of socketIds
const userSockets = new Map<number, Set<string>>();

export const initSocket = (server: any, clientUrl: string) => {
  io = new SocketServer(server, {
    cors: {
      origin: clientUrl,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Authentication error'));
    try {
      const payload = verifyAccessToken(token);
      (socket as any).userId = payload.userId;
      (socket as any).role = payload.role;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const userId = (socket as any).userId as number;
    if (!userSockets.has(userId)) userSockets.set(userId, new Set());
    userSockets.get(userId)!.add(socket.id);

    socket.join(`user:${userId}`);
    console.log(`[Socket] User ${userId} connected: ${socket.id}`);

    socket.on('disconnect', () => {
      userSockets.get(userId)?.delete(socket.id);
      if (userSockets.get(userId)?.size === 0) userSockets.delete(userId);
      console.log(`[Socket] User ${userId} disconnected: ${socket.id}`);
    });
  });

  return io;
};

export const getIO = (): SocketServer => {
  if (!io) throw new Error('Socket.io not initialized');
  return io;
};

export const emitToUser = (userId: number, event: string, data: any) => {
  getIO().to(`user:${userId}`).emit(event, data);
};

export const emitNotification = (userId: number, notification: any) => {
  emitToUser(userId, 'notification', notification);
};
