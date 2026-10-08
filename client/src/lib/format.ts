import type { ChatDTO, MessageDTO, UserDTO } from '@timba/shared';
import { stripFormatting } from '@timba/shared';
import { t } from '../strings';

export const fullName = (u: Pick<UserDTO, 'firstName' | 'lastName' | 'username'>) =>
  `${u.firstName} ${u.lastName}`.trim() || `@${u.username}`;

export const initials = (name: string) =>
  name
    .replace(/^@/, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w][0]?.toUpperCase() ?? '')
    .join('') || '?';

const AVATAR_COLORS = ['#e17076', '#faa774', '#a695e7', '#7bc862', '#6ec9cb', '#65aadd', '#ee7aae', '#f5b54a'];
export const avatarColor = (id: number) => AVATAR_COLORS[Math.abs(id) % AVATAR_COLORS.length]!;
export const nameColor = (id: number) => ['#d9534f', '#e67e22', '#8e44ad', '#27ae60', '#16a085', '#2980b9', '#c2185b', '#d4a017'][Math.abs(id) % 8]!;

const pad = (n: number) => String(n).padStart(2, '0');
export const timeHM = (ts: number) => {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export function chatListTime(ts: number) {
  const d = new Date(ts);
  const n = new Date();
  if (sameDay(d, n)) return timeHM(ts);
  const diff = (n.getTime() - ts) / 86400000;
  if (diff < 7) return d.toLocaleDateString(t.locale, { weekday: 'short' });
  return d.toLocaleDateString(t.locale, { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export function dayLabel(ts: number) {
  const d = new Date(ts);
  const n = new Date();
  if (sameDay(d, n)) return t.format.today;
  const y = new Date(n);
  y.setDate(n.getDate() - 1);
  if (sameDay(d, y)) return t.format.yesterday;
  // scheduled messages and reminders look ahead
  const tm = new Date(n);
  tm.setDate(n.getDate() + 1);
  if (sameDay(d, tm)) return t.format.tomorrow;
  return d.toLocaleDateString(t.locale, {
    day: 'numeric',
    month: 'long',
    year: d.getFullYear() === n.getFullYear() ? undefined : 'numeric',
  });
}

export const isSameDay = (a: number, b: number) => sameDay(new Date(a), new Date(b));

/** "8 октября 2026 г., 15:56:07" for a tooltip */
export const fullDateTime = (ts: number) =>
  new Date(ts).toLocaleString(t.locale, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function lastSeen(u: UserDTO) {
  if (u.isBot) return t.bots.subtitle;
  if (u.online) return t.format.online;
  if (u.lastSeenApprox) return t.format.approx[u.lastSeenApprox];
  if (!u.lastSeenAt) return t.format.seenLongAgo;
  const diff = Date.now() - u.lastSeenAt;
  if (diff < 60_000) return t.format.seenJustNow;
  if (diff < 3600_000) return t.format.seenMinutesAgo(Math.floor(diff / 60_000));
  if (isSameDay(u.lastSeenAt, Date.now())) return t.format.seenAt(timeHM(u.lastSeenAt));
  return t.format.seenOn(dayLabel(u.lastSeenAt).toLowerCase(), timeHM(u.lastSeenAt));
}

export function fileSize(n: number) {
  if (n < 1024) return `${n} ${t.format.bytes[0]}`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} ${t.format.bytes[1]}`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} ${t.format.bytes[2]}`;
  return `${(n / 1024 ** 3).toFixed(2)} ${t.format.bytes[3]}`;
}

export function duration(sec: number | null) {
  if (!sec) return '';
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export const membersLabel = (n: number) => `${n} ${plural(n, ...t.format.member)}`;

/** "12 тимов" for groups, "12 подписчиков" for channels */
export const chatMembersLabel = (c: Pick<ChatDTO, 'type' | 'memberCount'>) =>
  c.type === 'channel' ? t.chat.subscribers(c.memberCount) : membersLabel(c.memberCount);

/** Remaining time like "2 ч 5 мин" */
export function timeLeft(ms: number) {
  const m = Math.max(0, Math.ceil(ms / 60_000));
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} ч${m % 60 ? ` ${m % 60} мин` : ''}`;
  const d = Math.floor(h / 24);
  return `${d} д${h % 24 ? ` ${h % 24} ч` : ''}`;
}

/** Kinds of message whose text can be changed: not polls, stickers, cards or forwards (the server says the same). */
export const editableKind = (m: MessageDTO) =>
  m.kind !== 'service' && m.kind !== 'sticker' && !m.poll && !m.forwardedFrom && m.kind !== 'transfer' && m.kind !== 'fund' && m.kind !== 'checklist';

/** What leaving does to a chat one owns: the rights go to an heir, or the chat is deleted when nobody else is in it. */
export const ownerLeaving = (chat: ChatDTO): 'no' | 'heir' | 'alone' =>
  chat.me.role !== 'owner' ? 'no' : chat.memberCount - (chat.boostSubscribers ?? 0) <= 1 ? 'alone' : 'heir';

export function messagePreview(m: MessageDTO | null): string {
  if (!m) return '';
  if (m.kind === 'service') return m.text;
  if (m.poll) return t.poll.preview(m.poll.question);
  if (m.transfer) return `💸 ${t.cards.coinsTitle}: ${m.transfer.amount} ТК`;
  if (m.fund) return `💰 ${m.fund.title}`;
  if (m.checklist) return `☑️ ${m.checklist.title}`;
  if (m.kind === 'sticker') return t.stickers.preview(m.sticker?.emoji ?? m.text);
  if (m.text) return stripFormatting(m.text).replace(/\s+/g, ' ');
  const a = m.attachments;
  if (!a.length) return '';
  if (a[0]!.kind === 'voice') return `🎤 ${t.voice.voiceMsg}`;
  if (a[0]!.kind === 'round') return `📹 ${t.voice.roundMsg}`;
  if (a.every((x) => x.kind === 'photo')) return a.length > 1 ? t.format.photos(a.length) : t.format.photo;
  if (a.every((x) => x.kind === 'video')) return a.length > 1 ? t.format.videos(a.length) : t.format.video;
  if (a.every((x) => x.kind === 'file')) return a.length > 1 ? t.format.files(a.length) : a[0]!.name;
  const media = a.filter((x) => x.kind !== 'file');
  if (media.length === 1) return media[0]!.kind === 'photo' ? t.format.photo : t.format.video;
  return t.format.album;
}

export function chatTitle(c: ChatDTO) {
  return c.title || t.format.untitled;
}

export function userAgentLabel(ua: string) {
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad/.test(ua)
        ? 'iOS'
        : /Mac OS/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : t.format.device;
  const br = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /YaBrowser/.test(ua)
        ? t.format.yandex
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Chrome\//.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : t.format.browser;
  return `${br}, ${os}`;
}

/** "+79211234567" → "+7 921 123-45-67"; other countries: "+" and groups of digits. */
export function formatPhone(phone: string): string {
  const d = phone.replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('7')) return `+7 ${d.slice(1, 4)} ${d.slice(4, 7)}-${d.slice(7, 9)}-${d.slice(9)}`;
  return `+${d.replace(/(\d{3})(?=\d{4,})/g, '$1 ')}`;
}

/** "15:30" for today, "5 окт., 15:30" otherwise — when a timed mute ends. */
export function mutedUntilLabel(until: number): string {
  const d = new Date(until);
  const time = timeHM(until);
  if (isSameDay(until, Date.now())) return time;
  return `${d.toLocaleDateString(t.locale, { day: 'numeric', month: 'short' })}, ${time}`;
}

/** "30 нояб. 2025, 12:28" — the date under a photo in the viewer. */
export function viewerDate(ts: number) {
  const d = new Date(ts);
  const date = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }).replace(' г.', '');
  return `${date}, ${timeHM(ts)}`;
}
