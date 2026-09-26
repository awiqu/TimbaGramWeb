import type { Server } from 'socket.io';

let io: Server | null = null;
const online = new Map<number, number>();

export function setIo(server: Server | null) {
  io = server;
}

export const userRoom = (id: number) => `user:${id}`;
export const chatRoom = (id: number) => `chat:${id}`;

export function toUser(userId: number, event: string, data: unknown) {
  io?.to(userRoom(userId)).emit(event, data);
}

export function toChat(chatId: number, event: string, data: unknown) {
  io?.to(chatRoom(chatId)).emit(event, data);
}

export function toAll(event: string, data: unknown) {
  io?.emit(event, data);
}

export function joinChat(userId: number, chatId: number) {
  io?.in(userRoom(userId)).socketsJoin(chatRoom(chatId));
}

export function leaveChat(userId: number, chatId: number) {
  io?.in(userRoom(userId)).socketsLeave(chatRoom(chatId));
}

export function disconnectUser(userId: number) {
  io?.in(userRoom(userId)).disconnectSockets(true);
}

/** Disconnect every socket except those belonging to the given user ids. */
export async function disconnectAllExcept(keep: Set<number>) {
  if (!io) return;
  const sockets = await io.fetchSockets();
  for (const s of sockets) {
    if (!keep.has(s.data.userId as number)) s.disconnect(true);
  }
}

export function markOnline(userId: number): boolean {
  const n = online.get(userId) ?? 0;
  online.set(userId, n + 1);
  return n === 0;
}

export function markOffline(userId: number): boolean {
  const n = (online.get(userId) ?? 1) - 1;
  if (n <= 0) {
    online.delete(userId);
    return true;
  }
  online.set(userId, n);
  return false;
}

export const isOnline = (userId: number) => online.has(userId);
export const onlineCount = () => online.size;

export async function disconnectSessions(sessionIds: Set<string>, event: string) {
  if (!io) return;
  const sockets = await io.fetchSockets();
  for (const s of sockets) {
    if (sessionIds.has(s.data.sessionId as string)) {
      s.emit(event, {});
      s.disconnect(true);
    }
  }
}
