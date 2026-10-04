import type { BadgeDTO, ChatDTO, UserDTO } from '@timba/shared';
import { badgeUrl } from '../lib/api';
import { fullName } from '../lib/format';
import { useStore } from '../store';
import { t } from '../strings';
import { PremiumBadge } from './Premium';

type NameUser = Pick<UserDTO, 'id' | 'firstName' | 'lastName' | 'username'> & { premium?: boolean; badge?: BadgeDTO | null; isBot?: boolean };

/** The admin's badge: a small picture the size of a letter. */
export function UserBadge({ badge }: { badge: BadgeDTO }) {
  return (
    <img
      className="user-badge"
      src={badgeUrl(badge)}
      alt=""
      title={badge.title}
      draggable={false}
      onError={(e) => (e.currentTarget.style.display = 'none')}
    />
  );
}

/** What the store knows about the user right now: a badge or Премиум given a minute ago shows without a reload. */
type StoreState = ReturnType<typeof useStore.getState>;
const known = (s: StoreState, id: number) => (s.me?.id === id ? s.me : s.users[id]);

/**
 * A user's name the way the whole app shows it: the admin's badge on the left, the name, the Премиум star after it.
 * Use it wherever a name stands on its own (lists, headers, message authors) so no place misses a badge.
 * `name` replaces the text (a chat title, "Избранное"); the badges still follow the user.
 */
export function UserName({
  user,
  name,
  size = '1.05em',
  botTag = true,
}: {
  user: NameUser | null | undefined;
  name?: string;
  size?: number | string;
  /** the small «бот» label after the name of a bot */
  botTag?: boolean;
}) {
  const id = user?.id ?? 0;
  const liveBadge = useStore((s) => known(s, id)?.badge);
  const livePremium = useStore((s) => known(s, id)?.premium);
  const text = name ?? (user ? fullName(user) : '');
  if (!user) return <>{text}</>;
  const badge = liveBadge === undefined ? user.badge : liveBadge;
  const premium = livePremium === undefined ? user.premium : livePremium;
  return (
    <span className="user-name">
      {badge && <UserBadge badge={badge} />}
      {text}
      {premium && <PremiumBadge user={{ premium: true }} size={size} />}
      {botTag && user.isBot && <span className="bot-tag">{t.bots.tag}</span>}
    </span>
  );
}

/** A name known only by id (reply previews, forwards, "who wrote"): the badges come from what the store knows about the user. */
export function UserNameById({ id, name, size }: { id: number | null | undefined; name: string; size?: number | string }) {
  if (!id) return <>{name}</>;
  return <UserName user={{ id, firstName: '', lastName: '', username: '' }} name={name} size={size} />;
}

/** A chat's title in a list: a private chat carries its peer's badges, "Избранное", groups and channels show the plain title. */
export function ChatTitle({ chat }: { chat: Pick<ChatDTO, 'type' | 'title' | 'peer'> }) {
  const meId = useStore((s) => s.me?.id);
  if (chat.type !== 'private' || !chat.peer || chat.peer.id === meId) return <>{chat.title}</>;
  return <UserName user={chat.peer} name={chat.title} botTag={false} />;
}
