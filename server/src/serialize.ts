import type { FileDTO, FileKind, MessageDTO, MessageKind, PollDTO, UserDTO } from '@timba/shared';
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
  signature: string | null;
  poll_id: number | null;
  edited_at: number | null;
  created_at: number;
}

export interface PollRow {
  id: number;
  creator_id: number | null;
  question: string;
  /** JSON string[] */
  options: string;
  anonymous: number;
  multiple: number;
  quiz: number;
  correct_option: number | null;
  explanation: string;
  closed: number;
  close_at: number | null;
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

const ph = (n: number) => Array.from({ length: n }, () => '?').join(',');

/**
 * Poll DTOs. With a viewer, includes their votes and (for a quiz they answered) the correct option.
 * Without one (broadcasts) only public data is included.
 */
export function pollsDTO(pollIds: number[], viewerId?: number): Map<number, PollDTO> {
  const out = new Map<number, PollDTO>();
  const ids = [...new Set(pollIds)];
  if (!ids.length) return out;
  const polls = db.prepare(`SELECT * FROM polls WHERE id IN (${ph(ids.length)})`).all(...ids) as PollRow[];
  const counts = db
    .prepare(
      `SELECT poll_id, option_idx, COUNT(*) c FROM poll_votes WHERE poll_id IN (${ph(ids.length)})
       GROUP BY poll_id, option_idx`,
    )
    .all(...ids) as { poll_id: number; option_idx: number; c: number }[];
  const voters = db
    .prepare(
      `SELECT poll_id, COUNT(DISTINCT user_id) c FROM poll_votes WHERE poll_id IN (${ph(ids.length)}) GROUP BY poll_id`,
    )
    .all(...ids) as { poll_id: number; c: number }[];
  const mine =
    viewerId === undefined
      ? []
      : (db
          .prepare(`SELECT poll_id, option_idx FROM poll_votes WHERE user_id = ? AND poll_id IN (${ph(ids.length)})`)
          .all(viewerId, ...ids) as { poll_id: number; option_idx: number }[]);

  for (const p of polls) {
    const texts = JSON.parse(p.options) as string[];
    const options = texts.map((text, i) => ({
      text,
      voters: counts.find((c) => c.poll_id === p.id && c.option_idx === i)?.c ?? 0,
    }));
    const dto: PollDTO = {
      id: p.id,
      question: p.question,
      options,
      totalVoters: voters.find((v) => v.poll_id === p.id)?.c ?? 0,
      anonymous: !!p.anonymous,
      multiple: !!p.multiple,
      quiz: !!p.quiz,
      closed: !!p.closed,
      closeAt: p.close_at,
    };
    if (viewerId !== undefined) {
      dto.myVotes = mine.filter((m) => m.poll_id === p.id).map((m) => m.option_idx).sort((a, b) => a - b);
    }
    if (p.quiz && (p.closed || (dto.myVotes?.length ?? 0) > 0)) {
      dto.correctOption = p.correct_option;
      dto.explanation = p.explanation;
    }
    out.set(p.id, dto);
  }
  return out;
}

/**
 * Serialize messages.
 *
 * `viewerId` personalizes the result (own poll votes; in channels the author sees themself as the sender).
 * Without it the DTO is safe to broadcast to everybody in the chat.
 */
export function messagesDTO(rows: MessageRow[], viewerId?: number): MessageDTO[] {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);

  const attRows = db
    .prepare(
      `SELECT mf.message_id, f.* FROM message_files mf JOIN files f ON f.id = mf.file_id
       WHERE mf.message_id IN (${ph(ids.length)}) ORDER BY mf.position`,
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
    const rr = db.prepare(`SELECT * FROM messages WHERE id IN (${ph(replyIds.length)})`).all(...replyIds) as MessageRow[];
    for (const r of rr) replies.set(r.id, r);
  }
  const replyAtt = new Map<number, number>();
  if (replies.size) {
    const cnt = db
      .prepare(
        `SELECT message_id, COUNT(*) c FROM message_files WHERE message_id IN (${ph(replies.size)}) GROUP BY message_id`,
      )
      .all(...replies.keys()) as { message_id: number; c: number }[];
    for (const c of cnt) replyAtt.set(c.message_id, c.c);
  }

  // chats involved (channel posts hide their author)
  const chatIds = [...new Set([...rows.map((r) => r.chat_id), ...[...replies.values()].map((r) => r.chat_id)])];
  const chats = new Map(
    (
      db.prepare(`SELECT id, type, title FROM chats WHERE id IN (${ph(chatIds.length)})`).all(...chatIds) as {
        id: number;
        type: string;
        title: string;
      }[]
    ).map((c) => [c.id, c]),
  );
  const isChannelMsg = (r: MessageRow) => chats.get(r.chat_id)?.type === 'channel';

  // channel views: members that have read up to the post (always at least 1 — the author)
  const views = new Map<number, number>();
  for (const chatId of new Set(rows.filter(isChannelMsg).map((r) => r.chat_id))) {
    const reads = (
      db.prepare('SELECT last_read_id FROM chat_members WHERE chat_id = ?').all(chatId) as { last_read_id: number }[]
    ).map((m) => m.last_read_id);
    for (const r of rows) {
      if (r.chat_id === chatId) views.set(r.id, Math.max(1, reads.filter((x) => x >= r.id).length));
    }
  }

  const pollIds = [...rows.map((r) => r.poll_id), ...[...replies.values()].map((r) => r.poll_id)].filter(
    (x): x is number => x != null,
  );
  const polls = pollsDTO(pollIds, viewerId);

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
        const pollQ = rep.poll_id ? polls.get(rep.poll_id)?.question : undefined;
        replyTo = {
          id: rep.id,
          senderName: isChannelMsg(rep)
            ? (chats.get(rep.chat_id)?.title ?? '')
            : su
              ? displayName(su)
              : txt.labels.deletedAccount,
          text: rep.text || (pollQ ? txt.labels.pollPreview(pollQ) : replyAtt.get(rep.id) ? txt.labels.media : ''),
          kind: rep.kind,
          deleted: false,
        };
      } else {
        replyTo = { id: r.reply_to_id, senderName: '', text: txt.labels.deletedMessage, kind: 'text', deleted: true };
      }
    }
    const channel = isChannelMsg(r);
    const post = channel && r.kind !== 'service';
    const showSender = !channel || (viewerId !== undefined && r.sender_id === viewerId);
    const sender = showSender && r.sender_id ? users.get(r.sender_id) : undefined;
    return {
      id: r.id,
      chatId: r.chat_id,
      senderId: showSender ? r.sender_id : null,
      sender: sender ? userDTO(sender) : null,
      kind: r.kind,
      text: r.text,
      replyTo,
      forwardedFrom: r.forwarded_from_name ? { id: r.forwarded_from_id, name: r.forwarded_from_name } : null,
      attachments: atts.get(r.id) ?? [],
      poll: r.poll_id ? (polls.get(r.poll_id) ?? null) : null,
      signature: post ? r.signature : null,
      views: post ? (views.get(r.id) ?? 1) : null,
      editedAt: r.edited_at,
      createdAt: r.created_at,
    };
  });
}

export function messageDTO(r: MessageRow, viewerId?: number): MessageDTO {
  return messagesDTO([r], viewerId)[0]!;
}
