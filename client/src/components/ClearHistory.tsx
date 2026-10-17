import type { ChatDTO } from '@timba/shared';
import { post } from '../lib/api';
import { clearChatLocal, toast, toastError, upsertChat, useStore } from '../store';
import { t } from '../strings';
import { Confirm } from './ui';

/** Who may wipe the history for everybody: either side of a private chat, owners and admins with the right elsewhere. */
export const canClearForAll = (chat: ChatDTO) => (chat.type === 'private' ? chat.me.isMember : chat.me.isMember && chat.me.rights.deleteMessages);

/** «Очистить историю»: for everybody when the person may, otherwise only from their own view. */
export function ClearHistoryModal({ chat, onClose }: { chat: ChatDTO; onClose: () => void }) {
  const meId = useStore((s) => s.me?.id);
  const forAll = canClearForAll(chat);
  const saved = chat.type === 'private' && (!chat.peer || chat.peer.id === meId);
  const text = !forAll
    ? t.sidebar.clearHistoryText
    : saved
      ? t.sidebar.deleteChatSaved
      : chat.type === 'private'
        ? t.sidebar.clearHistoryBoth(chat.title)
        : t.sidebar.clearHistoryAll;
  return (
    <Confirm
      title={t.sidebar.clearHistory}
      text={text}
      confirmLabel={t.sidebar.clear}
      danger
      onClose={onClose}
      onConfirm={async () => {
        try {
          upsertChat(await post<ChatDTO>(`/api/chats/${chat.id}/clear`, { forAll }));
          clearChatLocal(chat.id);
          toast(t.sidebar.clearHistoryDone);
        } catch (e) {
          toastError(e);
        }
      }}
    />
  );
}
