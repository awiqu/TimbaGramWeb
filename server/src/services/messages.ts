import { EV, MESSAGES_PAGE } from '@timba/shared';
import { db, now } from '../db.js';
import { badRequest, forbidden, notFound } from '../errors.js';
import { type ChatRow, getMember, membership, requireView, rightsOf } from '../permissions.js';
import { toChat, toUser } from '../realtime.js';
import {
  type FileRow,
  type MessageRow,
  type UserRow,
  displayName,
  getMessageRow,
  getUserRow,
  messageDTO,
  messagesDTO,
} from '../serialize.js';
import { serviceMessage, touchChat } from './chats.js';
import { txt } from '../strings.js';

export function listMessages(chatId: number, viewer: UserRow, opts: { before?: number; after?: number; limit?: number }) {
  const limit = Math.min(Math.max(opts.limit ?? MESSAGES_PAGE, 1), 100);
  const hidden = 'id NOT IN (SELECT message_id FROM message_hidden WHERE user_id = @viewer)';
  let rows: MessageRow[];
  if (opts.after) {
    rows = db
      .prepare(`SELECT * FROM messages WHERE chat_id = @chat AND id > @after AND ${hidden} ORDER BY id ASC LIMIT @limit`)
      .all({ chat: chatId, after: opts.after, viewer: viewer.id, limit }) as MessageRow[];
  } else {
    rows = (
      db
        .prepare(
          `SELECT * FROM messages WHERE chat_id = @chat AND id < @before AND ${hidden} ORDER BY id DESC LIMIT @limit`,
        )
        .all({ chat: chatId, before: opts.before ?? Number.MAX_SAFE_INTEGER, viewer: viewer.id, limit }) as MessageRow[]
    ).reverse();
  }
  return messagesDTO(rows);
}

function loadOwnFiles(fileIds: string[], user: UserRow): FileRow[] {
  if (!fileIds.length) return [];
  const rows = db
    .prepare(`SELECT * FROM files WHERE id IN (${fileIds.map(() => '?').join(',')})`)
    .all(...fileIds) as FileRow[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return fileIds.map((id) => {
    const f = byId.get(id);
    if (!f || f.uploader_id !== user.id) throw badRequest(txt.errors.fileNotFound);
    return f;
  });
}

function insertMessage(
  chat: ChatRow,
  sender: UserRow,
  data: { text: string; replyToId?: number | null; files: FileRow[]; fwdId?: number | null; fwdName?: string | null },
): MessageRow {
  const t = now();
  const id = db.transaction(() => {
    const res = db
      .prepare(
        `INSERT INTO messages (chat_id, sender_id, kind, text, reply_to_id, forwarded_from_id, forwarded_from_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        chat.id,
        sender.id,
        data.files.length ? 'media' : 'text',
        data.text,
        data.replyToId ?? null,
        data.fwdId ?? null,
        data.fwdName ?? null,
        t,
      );
    const mid = Number(res.lastInsertRowid);
    const ins = db.prepare('INSERT INTO message_files (message_id, file_id, position) VALUES (?, ?, ?)');
    data.files.forEach((f, i) => ins.run(mid, f.id, i));
    db.prepare('UPDATE chat_members SET last_read_id = ? WHERE chat_id = ? AND user_id = ?').run(mid, chat.id, sender.id);
    touchChat(chat.id, t);
    return mid;
  })();
  return getMessageRow(id)!;
}

export function sendMessage(
  chatId: number,
  user: UserRow,
  input: { text: string; replyToId?: number | null; fileIds: string[]; clientId?: string },
) {
  const chat = requireView(chatId, user);
  const me = membership(chat, user);
  if (!me.canSend) throw forbidden(me.mutedUntil ? txt.errors.cannotWriteMuted : txt.errors.cannotWrite);
  if (input.fileIds.length && !me.canSendMedia) throw forbidden(txt.errors.mediaForbidden);
  const files = loadOwnFiles(input.fileIds, user);
  let replyToId = input.replyToId ?? null;
  if (replyToId) {
    const r = getMessageRow(replyToId);
    if (!r || r.chat_id !== chat.id) replyToId = null;
  }
  const row = insertMessage(chat, user, { text: input.text.trim(), replyToId, files });
  const dto = { ...messageDTO(row), clientId: input.clientId };
  toChat(chat.id, EV.messageNew, dto);
  return dto;
}

export function editMessage(messageId: number, user: UserRow, text: string) {
  const m = getMessageRow(messageId);
  if (!m) throw notFound(txt.errors.messageNotFound);
  if (m.sender_id !== user.id || m.kind === 'service' || m.forwarded_from_name) throw forbidden(txt.errors.cannotEditMessage);
  const chat = requireView(m.chat_id, user);
  if (!membership(chat, user).canSend) throw forbidden();
  const trimmed = text.trim();
  if (!trimmed && m.kind !== 'media') throw badRequest(txt.errors.emptyMessage);
  db.prepare('UPDATE messages SET text = ?, edited_at = ? WHERE id = ?').run(trimmed, now(), m.id);
  const dto = messageDTO(getMessageRow(m.id)!);
  toChat(m.chat_id, EV.messageEdit, dto);
  return dto;
}

export function canDeleteForAll(chat: ChatRow, user: UserRow, m: MessageRow): boolean {
  if (m.sender_id === user.id) return true;
  if (chat.type === 'private') return !!getMember(chat.id, user.id);
  return rightsOf(user, chat, getMember(chat.id, user.id)).deleteMessages;
}

export function deleteMessages(ids: number[], user: UserRow, forAll: boolean) {
  const rows = db
    .prepare(`SELECT * FROM messages WHERE id IN (${ids.map(() => '?').join(',')})`)
    .all(...ids) as MessageRow[];
  const byChat = new Map<number, MessageRow[]>();
  for (const r of rows) byChat.set(r.chat_id, [...(byChat.get(r.chat_id) ?? []), r]);

  for (const [chatId, msgs] of byChat) {
    const chat = requireView(chatId, user);
    if (forAll) {
      for (const m of msgs) if (!canDeleteForAll(chat, user, m)) throw forbidden(txt.errors.cannotDeleteForAll);
    }
    const mids = msgs.map((m) => m.id);
    if (forAll) {
      db.prepare(`DELETE FROM messages WHERE id IN (${mids.map(() => '?').join(',')})`).run(...mids);
      toChat(chatId, EV.messageDelete, { chatId, ids: mids });
    } else {
      const ins = db.prepare('INSERT OR IGNORE INTO message_hidden (message_id, user_id) VALUES (?, ?)');
      db.transaction(() => mids.forEach((id) => ins.run(id, user.id)))();
      toUser(user.id, EV.messageDelete, { chatId, ids: mids });
    }
  }
}

export function forwardMessages(ids: number[], fromChatId: number, toChatId: number, user: UserRow) {
  requireView(fromChatId, user);
  const target = requireView(toChatId, user);
  const tm = membership(target, user);
  if (!tm.canSend) throw forbidden(txt.errors.cannotWrite);
  const rows = db
    .prepare(
      `SELECT * FROM messages WHERE chat_id = ? AND kind != 'service' AND id IN (${ids.map(() => '?').join(',')}) ORDER BY id`,
    )
    .all(fromChatId, ...ids) as MessageRow[];
  const out = [];
  for (const r of rows) {
    const files = db
      .prepare('SELECT f.* FROM message_files mf JOIN files f ON f.id = mf.file_id WHERE mf.message_id = ? ORDER BY position')
      .all(r.id) as FileRow[];
    if (files.length && !tm.canSendMedia) throw forbidden(txt.errors.mediaForbidden);
    let fwdId = r.forwarded_from_id;
    let fwdName = r.forwarded_from_name;
    if (!fwdName) {
      const s = r.sender_id ? getUserRow(r.sender_id) : undefined;
      fwdId = s?.id ?? null;
      fwdName = s ? displayName(s) : txt.labels.deletedAccount;
    }
    const row = insertMessage(target, user, { text: r.text, files, fwdId, fwdName });
    const dto = messageDTO(row);
    toChat(target.id, EV.messageNew, dto);
    out.push(dto);
  }
  return out;
}

export function markRead(chatId: number, user: UserRow, messageId: number) {
  const m = getMember(chatId, user.id);
  if (!m || messageId <= m.last_read_id) return;
  const maxId = (db.prepare('SELECT COALESCE(MAX(id), 0) id FROM messages WHERE chat_id = ?').get(chatId) as { id: number }).id;
  const id = Math.min(messageId, maxId);
  db.prepare('UPDATE chat_members SET last_read_id = ? WHERE chat_id = ? AND user_id = ?').run(id, chatId, user.id);
  toChat(chatId, EV.messageRead, { chatId, userId: user.id, lastReadId: id });
}

export function setPinned(chatId: number, messageId: number, user: UserRow, pinned: boolean) {
  const chat = requireView(chatId, user);
  if (!membership(chat, user).canPin) throw forbidden(txt.errors.cannotPin);
  const m = getMessageRow(messageId);
  if (!m || m.chat_id !== chatId) throw notFound(txt.errors.messageNotFound);
  if (pinned) {
    db.prepare('INSERT OR IGNORE INTO pinned_messages (chat_id, message_id, pinned_at) VALUES (?, ?, ?)').run(chatId, messageId, now());
    if (chat.type === 'group') {
      const snippet = m.text ? txt.service.pinnedQuote(`${m.text.slice(0, 40)}${m.text.length > 40 ? '…' : ''}`) : txt.service.pinnedFallback;
      serviceMessage(chatId, user.id, txt.service.pinned(displayName(user), snippet));
    }
  } else {
    db.prepare('DELETE FROM pinned_messages WHERE chat_id = ? AND message_id = ?').run(chatId, messageId);
  }
  const pins = messagesDTO(
    db
      .prepare(
        'SELECT m.* FROM pinned_messages p JOIN messages m ON m.id = p.message_id WHERE p.chat_id = ? ORDER BY m.id DESC LIMIT 50',
      )
      .all(chatId) as MessageRow[],
  );
  toChat(chatId, EV.pinsChanged, { chatId, pinned: pins });
}

export function sharedMedia(chatId: number, viewer: UserRow, kind: 'media' | 'file', before?: number) {
  requireView(chatId, viewer);
  const kinds = kind === 'media' ? "('photo','video')" : "('file')";
  const rows = db
    .prepare(
      `SELECT f.*, m.id AS message_id FROM message_files mf
       JOIN messages m ON m.id = mf.message_id JOIN files f ON f.id = mf.file_id
       WHERE m.chat_id = ? AND f.kind IN ${kinds} AND m.id < ?
       AND m.id NOT IN (SELECT message_id FROM message_hidden WHERE user_id = ?)
       ORDER BY m.id DESC, mf.position LIMIT 60`,
    )
    .all(chatId, before ?? Number.MAX_SAFE_INTEGER, viewer.id) as (FileRow & { message_id: number })[];
  return rows;
}
