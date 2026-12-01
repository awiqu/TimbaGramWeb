import type { ChatDTO, FolderDTO, FolderFilters } from '@timba/shared';

export function isUnreadChat(chat: ChatDTO): boolean {
  return chat.unreadCount > 0 || !!chat.markedUnread || chat.unreadMentions.length > 0;
}

/** Same rules as Telegram folders: explicit exclusions win, then inclusions, then the filters. */
export function inFolder(chat: ChatDTO, f: FolderDTO): boolean {
  if (!chat.me.isMember) return false;
  if (f.excludeIds.includes(chat.id)) return false;
  if (f.includeIds.includes(chat.id)) return true;
  const fl = f.filters;
  const typeOk =
    (chat.type === 'private' && fl.private) || (chat.type === 'group' && fl.groups) || (chat.type === 'channel' && fl.channels);
  if (!typeOk) return false;
  if (fl.excludeMuted && chat.me.notificationsMuted) return false;
  if (fl.excludeRead && !isUnreadChat(chat)) return false;
  if (fl.excludeArchived && chat.archived) return false;
  return true;
}

/** Pinned chats first (most recently pinned on top), then by last activity. */
export function sortChats(list: ChatDTO[]): ChatDTO[] {
  return [...list].sort((a, b) => {
    if (a.pinnedAt || b.pinnedAt) return (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0);
    return b.lastActivityAt - a.lastActivityAt;
  });
}

export const emptyFilters = (): FolderFilters => ({
  private: false,
  groups: false,
  channels: false,
  excludeMuted: false,
  excludeRead: false,
  excludeArchived: true,
});
