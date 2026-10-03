import type { MessageDTO } from '@timba/shared';
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { post } from '../lib/api';
import { addMessage, toast, toastError, useStore } from '../store';
import { Avatar, Modal } from './ui';
import { t } from '../strings';
import { ChatTitle } from './UserName';

export default function ForwardDialog({
  fromChatId,
  ids,
  onClose,
  onDone,
}: {
  fromChatId: number;
  ids: number[];
  onClose: () => void;
  onDone: () => void;
}) {
  const chatsMap = useStore((s) => s.chats);
  const meId = useStore((s) => s.me?.id);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const chats = useMemo(
    () =>
      Object.values(chatsMap)
        .filter((c) => c.me.isMember && c.me.canSend)
        .filter((c) => !q || c.title.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => b.lastActivityAt - a.lastActivityAt),
    [chatsMap, q],
  );

  async function forward(toChatId: number) {
    // a double click must not forward everything twice
    if (busy) return;
    setBusy(true);
    try {
      const list = await post<MessageDTO[]>('/api/messages/forward', { ids, fromChatId, toChatId });
      list.forEach((m) => addMessage(m, { fromSelf: true }));
      toast(ids.length > 1 ? t.forward.doneMany : t.forward.doneOne);
      onDone();
      onClose();
      if (toChatId !== fromChatId) navigate(`/c/${toChatId}`);
    } catch (e) {
      toastError(e);
      setBusy(false);
    }
  }

  return (
    <Modal title={t.forward.title} onClose={onClose} className="picker-modal">
      <div className="search-box inline">
        <Search size={18} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.forward.search} />
      </div>
      <div className="picker-list">
        {chats.map((c) => (
          <button key={c.id} className="chat-item compact" onClick={() => forward(c.id)}>
            <Avatar
              id={c.peer?.id ?? c.id}
              name={c.title}
              fileId={c.type === 'private' ? c.peer?.avatarFileId : c.avatarFileId}
              size={42}
              saved={c.peer?.id === meId}
            />
            <div className="chat-item-body">
              <span className="chat-item-title">
                <ChatTitle chat={c} />
              </span>
            </div>
          </button>
        ))}
        {!chats.length && <div className="list-hint">{t.forward.noChats}</div>}
      </div>
    </Modal>
  );
}
