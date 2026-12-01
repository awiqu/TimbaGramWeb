import type { Server as HttpServer } from 'node:http';
import fastifyCookie from '@fastify/cookie';
import { EV } from '@timba/shared';
import { Server } from 'socket.io';
import { attachCalls } from './calls.js';
import { attachGroupCalls } from './groupCalls.js';
import { SESSION_COOKIE, assertAccess, resolveToken } from './auth.js';
import { db, now } from './db.js';
import { deviceAccessAllowed } from './deviceAccess.js';
import { assertDevice, deviceFromCookies } from './devices.js';
import { HttpError } from './errors.js';
import { canView, getChat, getMember, membership } from './permissions.js';
import { chatRoom, connectedUserIds, markOffline, markOnline, setIo, setSocketActive, toUser, userRoom } from './realtime.js';
import { privacyAllows, blockedIdsOf, getUserRow, lastSeenApprox } from './serialize.js';

/** Online/offline, respecting "last seen" privacy and blocks. */
function broadcastPresence(uid: number, online: boolean, lastSeenAt: number) {
  const u = getUserRow(uid);
  if (!u) return;
  const hidden = { userId: uid, online: false, lastSeenAt: null, lastSeenApprox: lastSeenApprox(online, lastSeenAt) };
  const viewers = connectedUserIds().filter(id => id !== uid).map(id => ({ id }));
  const blocked = new Set(blockedIdsOf(uid));
  for (const { id } of viewers) toUser(id, EV.presence, privacyAllows(u, 'lastSeen', id)
    ? { userId: uid, online, lastSeenAt, lastSeenApprox: null }
    : { ...hidden, ...(blocked.has(id) ? { lastSeenApprox: 'long' } : {}) });
}

export function attachSocket(server: HttpServer): Server {
  const io = new Server(server, {
    serveClient: false,
    maxHttpBufferSize: 1e5,
    allowRequest: (req, callback) => {
      const allowed = deviceAccessAllowed(fastifyCookie.parse(req.headers.cookie ?? ''));
      callback(allowed ? null : 'Forbidden', allowed);
    },
  });
  setIo(io);

  io.use((socket, next) => {
    const cookies = fastifyCookie.parse(socket.handshake.headers.cookie ?? '');
    if (!deviceAccessAllowed(cookies)) return next(new Error('forbidden'));
    const auth = resolveToken(cookies[SESSION_COOKIE]);
    if (!auth) return next(new Error('unauthorized'));
    const deviceId = deviceFromCookies(cookies);
    try {
      assertAccess(auth.user, auth.session);
      if (deviceId) assertDevice(deviceId, auth.user, auth.session);
    } catch (e) {
      return next(new Error(e instanceof HttpError ? e.code : 'forbidden'));
    }
    socket.data.deviceId = deviceId;
    socket.data.userId = auth.user.id;
    socket.data.sessionId = auth.session.id;
    // the admin signed in as the user stays invisible: no online status
    socket.data.stealth = !!auth.session.impersonator_id;
    next();
  });

  io.on('connection', (socket) => {
    const uid = socket.data.userId as number;
    const stealth = !!socket.data.stealth;
    socket.join(userRoom(uid));
    const chats = db.prepare('SELECT chat_id FROM chat_members WHERE user_id = ?').all(uid) as { chat_id: number }[];
    for (const c of chats) socket.join(chatRoom(c.chat_id));

    if (!stealth && markOnline(uid)) broadcastPresence(uid, true, now());
    attachCalls(socket, uid);
    attachGroupCalls(socket, uid);

    socket.on('typing', (data: { chatId?: number; action?: string }) => {
      const chatId = Number(data?.chatId);
      if (!chatId || !socket.rooms.has(chatRoom(chatId))) return;
      const chat = getChat(chatId);
      const user = getUserRow(uid);
      // nobody sees who is typing a channel post
      if (!chat || !user || chat.type === 'channel' || !membership(chat, user).canSend) return;
      const action = data?.action === 'voice' || data?.action === 'round' ? data.action : undefined;
      socket.to(chatRoom(chatId)).emit(EV.typing, { chatId, userId: uid, ...(action ? { action } : {}) });
    });

    // subscribe to a chat you are not a member of (public group preview / global admin)
    socket.on('chat:watch', (data: { chatId?: number }) => {
      const chatId = Number(data?.chatId);
      const chat = chatId ? getChat(chatId) : undefined;
      const user = getUserRow(uid);
      if (chat && user && canView(chat, user)) socket.join(chatRoom(chatId));
    });

    socket.on('chat:unwatch', (data: { chatId?: number }) => {
      const chatId = Number(data?.chatId);
      if (chatId && !getMember(chatId, uid)) socket.leave(chatRoom(chatId));
    });

    // the tab is visible: this user reads messages live and needs no push notifications
    // (the admin watching as the user does not count: the real user still needs their pushes)
    socket.on('client:active', (data: { active?: boolean }) => !stealth && setSocketActive(uid, socket.id, !!data?.active));

    socket.on('disconnect', () => {
      setSocketActive(uid, socket.id, false);
      if (!stealth && markOffline(uid)) {
        const t = now();
        db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(t, uid);
        broadcastPresence(uid, false, t);
      }
    });
  });

  return io;
}
