import type { FileDTO, FileKind, MessageDTO, MessageKind, UserDTO } from '@timba/shared';
import { db } from './db.js';
import { isOnline } from './realtime.js';
import { txt } from './strings.js';

export interface UserRow {
  id: number;
  username: string;
  first_name: string;
  last_name: string;
  bio: string;
  avatar_file_id: string | null;
  password_hash: string;
  is_banned: number;
  ban_reason: string;
  prefs: string;
  created_at: number;
  last_seen_at: number | null;
}

export interface FileRow {
  id: string;
  uploader_id: number | null;
  kind: FileKind;
  path: string;
  thumb_path: string | null;
  mime: string;
  size: number;
  name: string;
  width: number | null;
  height: number | null;
  duration: number | null;
  created_at: number;
}

export interface MessageRow {
  id: number;
  chat_id: number;
  sender_id: number | null;
  kind: MessageKind;
  text: string;
  reply_to_id: number | null;
  forwarded_from_id: number | null;
  forwarded_from_name: string | null;
  edited_at: number | null;
  created_at: number;
}

export function userDTO(r: UserRow): UserDTO {
  return {
    id: r.id,
    username: r.username,
    firstName: r.first_name,
    lastName: r.last_name,
    bio: r.bio,
    avatarFileId: r.avatar_file_id,
    lastSeenAt: r.last_seen_at,
    online: isOnline(r.id),
  };
}

export function displayName(r: Pick<UserRow, 'first_name' | 'last_name' | 'username'>): string {
  const n = `${r.first_name} ${r.last_name}`.trim();
  return n || `@${r.username}`;
}

export function getUserRow(id: number): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}

export function getUserByUsername(username: string): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE username = ?').get(username) as UserRow | undefined;
}

export function usersByIds(ids: Iterable<number>): Map<number, UserRow> {
  const list = [...new Set(ids)];
  const out = new Map<number, UserRow>();
  if (!list.length) return out;
  const rows = db
    .prepare(`SELECT * FROM users WHERE id IN (${list.map(() => '?').join(',')})`)
    .all(...list) as UserRow[];
  for (const r of rows) out.set(r.id, r);
  return out;
}

export function fileDTO(r: FileRow): FileDTO {
  return {
    id: r.id,
    kind: r.kind,
    mime: r.mime,
    size: r.size,
    name: r.name,
    width: r.width,
    height: r.height,
    duration: r.duration,
    hasThumb: !!r.thumb_path,
  };
}

export function getMessageRow(id: number): MessageRow | undefined {
  return db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as MessageRow | undefined;
}

export function messagesDTO(rows: MessageRow[]): MessageDTO[] {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');

  const attRows = db
    .prepare(
      `SELECT mf.message_id, f.* FROM message_files mf JOIN files f ON f.id = mf.file_id
       WHERE mf.message_id IN (${ph}) ORDER BY mf.position`,
    )
    .all(...ids) as (FileRow & { message_id: number })[];
  const atts = new Map<number, FileDTO[]>();
  for (const a of attRows) {
    const list = atts.get(a.message_id) ?? [];
    list.push(fileDTO(a));
    atts.set(a.message_id, list);
  }

  const replyIds = [...new Set(rows.map((r) => r.reply_to_id).filter((x): x is number => !!x))];
  const replies = new Map<number, MessageRow>();
  if (replyIds.length) {
    const rr = db
      .prepare(`SELECT * FROM messages WHERE id IN (${replyIds.map(() => '?').join(',')})`)
      .all(...replyIds) as MessageRow[];
    for (const r of rr) replies.set(r.id, r);
  }
  const replyAtt = new Map<number, number>();
  if (replies.size) {
    const cnt = db
      .prepare(
        `SELECT message_id, COUNT(*) c FROM message_files WHERE message_id IN (${[...replies.keys()]
          .map(() => '?')
          .join(',')}) GROUP BY message_id`,
      )
      .all(...replies.keys()) as { message_id: number; c: number }[];
    for (const c of cnt) replyAtt.set(c.message_id, c.c);
  }

  const users = usersByIds(
    [...rows.map((r) => r.sender_id), ...[...replies.values()].map((r) => r.sender_id)].filter(
      (x): x is number => x != null,
    ),
  );

  return rows.map((r) => {
    let replyTo: MessageDTO['replyTo'] = null;
    if (r.reply_to_id) {
      const rep = replies.get(r.reply_to_id);
      if (rep) {
        const su = rep.sender_id ? users.get(rep.sender_id) : undefined;
        replyTo = {
          id: rep.id,
          senderName: su ? displayName(su) : txt.labels.deletedAccount,
          text: rep.text || (replyAtt.get(rep.id) ? txt.labels.media : ''),
          kind: rep.kind,
          deleted: false,
        };
      } else {
        replyTo = { id: r.reply_to_id, senderName: '', text: txt.labels.deletedMessage, kind: 'text', deleted: true };
      }
    }
    const sender = r.sender_id ? users.get(r.sender_id) : undefined;
    return {
      id: r.id,
      chatId: r.chat_id,
      senderId: r.sender_id,
      sender: sender ? userDTO(sender) : null,
      kind: r.kind,
      text: r.text,
      replyTo,
      forwardedFrom: r.forwarded_from_name ? { id: r.forwarded_from_id, name: r.forwarded_from_name } : null,
      attachments: atts.get(r.id) ?? [],
      editedAt: r.edited_at,
      createdAt: r.created_at,
    };
  });
}

export function messageDTO(r: MessageRow): MessageDTO {
  return messagesDTO([r])[0]!;
}
