import type { ChatDTO } from '@timba/shared';
import { post } from '../lib/api';
import { setBlocked, toast, toastError, useStore } from '../store';
import { t } from '../strings';
import { Confirm } from './ui';

/**
 * «Удалить чат» in a private chat. A person may be asked to delete it for the other one too; with a bot the
 * question is whether to stop it (block) as well, like «Delete and stop bot» in Telegram.
 */
export function DeleteChatModal({ chat, onClose }: { chat: ChatDTO; onClose: () => void }) {
  const meId = useStore((s) => s.me?.id);
  const peer = chat.peer;
  const saved = !peer || peer.id === meId;
  const bot = !saved && !!peer?.isBot;
  return (
    <Confirm
      title={t.sidebar.deleteChat}
      text={saved ? t.sidebar.deleteChatSaved : t.sidebar.deleteChatText(chat.title)}
      confirmLabel={t.sidebar.deleteChat}
      checkbox={saved ? undefined : bot ? t.sidebar.deleteChatBlockBot : t.sidebar.deleteChatBoth(chat.title)}
      danger
      onClose={onClose}
      onConfirm={async (checked) => {
        try {
          await post(`/api/chats/${chat.id}/delete`, { forBoth: !bot && checked });
          if (bot && checked && peer) await setBlocked(peer.id, true);
          toast(t.sidebar.deleteChatDone);
        } catch (e) {
          toastError(e);
        }
      }}
    />
  );
}
