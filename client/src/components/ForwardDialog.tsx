import type { ChatDTO, MessageDTO } from '@timba/shared';
import { Check, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { post } from '../lib/api';
import { addMessage, toast, toastError, upsertChat, useStore } from '../store';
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
  const [hideSender, setHideSender] = useState(false);
  // several chats at once: a tap marks a chat, the button below sends
  const [multi, setMulti] = useState(false);
  const [picked, setPicked] = useState<Set<number | 'saved'>>(new Set());
  const navigate = useNavigate();
  const isSaved = (c: ChatDTO) => c.type === 'private' && c.peer?.id === meId;
  const savedChat = useMemo(() => Object.values(chatsMap).find(isSaved), [chatsMap, meId]); // eslint-disable-line react-hooks/exhaustive-deps
  const query = q.trim().toLowerCase().replace(/^@/, '');
  // «Избранное» always comes first, even before its chat was ever opened
  const showSaved = !query || t.common.savedMessages.toLowerCase().includes(query);
  const chats = useMemo(
    () =>
      Object.values(chatsMap)
        .filter((c) => c.me.isMember && c.me.canSend && !isSaved(c))
        .filter(
          (c) =>
            !query ||
            c.title.toLowerCase().includes(query) ||
            !!c.peer?.username.toLowerCase().includes(query) ||
            !!c.publicUsername?.toLowerCase().includes(query),
        )
        .sort((a, b) => b.lastActivityAt - a.lastActivityAt),
    [chatsMap, query], // eslint-disable-line react-hooks/exhaustive-deps
  );

  async function forward(target: number | 'saved') {
    // a double click must not forward everything twice
    if (busy) return;
    setBusy(true);
    try {
      let toChatId: number;
      if (target === 'saved') {
        const c = savedChat ?? (await post<ChatDTO>('/api/chats/private', { userId: meId }));
        upsertChat(c);
        toChatId = c.id;
      } else toChatId = target;
      const list = await post<MessageDTO[]>('/api/messages/forward', { ids, fromChatId, toChatId, hideSender });
      list.forEach((m) => addMessage(m, { fromSelf: true }));
      onDone();
      onClose();
      // saved for later: the chat stays open, like in Telegram
      if (target === 'saved' && toChatId !== fromChatId) toast(ids.length > 1 ? t.forward.savedMany : t.forward.savedOne);
      else {
        toast(ids.length > 1 ? t.forward.doneMany : t.forward.doneOne);
        if (toChatId !== fromChatId) navigate(`/c/${toChatId}`);
      }
    } catch (e) {
      toastError(e);
      setBusy(false);
    }
  }

  const pick = (target: number | 'saved') =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(target)) n.delete(target);
      else n.add(target);
      return n;
    });
  const tap = (target: number | 'saved') => (multi ? pick(target) : void forward(target));

  async function forwardMany() {
    if (busy || !picked.size) return;
    setBusy(true);
    let sent = 0;
    try {
      for (const target of picked) {
        let toChatId: number;
        if (target === 'saved') {
          const c = savedChat ?? (await post<ChatDTO>('/api/chats/private', { userId: meId }));
          upsertChat(c);
          toChatId = c.id;
        } else toChatId = target;
        const list = await post<MessageDTO[]>('/api/messages/forward', { ids, fromChatId, toChatId, hideSender });
        list.forEach((m) => addMessage(m, { fromSelf: true }));
        sent++;
      }
      onDone();
      onClose();
      toast(t.forward.doneChats(sent));
    } catch (e) {
      // what already went stays sent: say so, keep the window for the rest
      if (sent) toast(t.forward.doneChats(sent));
      toastError(e);
      setPicked((s) => new Set([...s].slice(sent)));
      setBusy(false);
    }
  }

  const mark = (target: number | 'saved') =>
    multi && (
      <span className={`pick-mark${picked.has(target) ? ' on' : ''}`} aria-hidden>
        {picked.has(target) && <Check size={16} />}
      </span>
    );

  return (
    <Modal
      title={t.forward.title}
      onClose={onClose}
      className="picker-modal"
      footer={
        multi ? (
          <button className="btn primary" disabled={busy || !picked.size} onClick={() => void forwardMany()}>
            {t.forward.sendTo(picked.size)}
          </button>
        ) : undefined
      }
    >
      <div className="search-box inline">
        <Search size={18} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.forward.search} />
      </div>
      <label className="check-row">
        <input type="checkbox" checked={hideSender} onChange={(e) => setHideSender(e.target.checked)} />
        <span>{t.forward.hideSender}</span>
      </label>
      <label className="check-row">
        <input
          type="checkbox"
          checked={multi}
          onChange={(e) => {
            setMulti(e.target.checked);
            setPicked(new Set());
          }}
        />
        <span>{t.forward.several}</span>
      </label>
      <div className="picker-list">
        {showSaved && meId !== undefined && (
          <button className="chat-item compact" onClick={() => tap('saved')}>
            <Avatar id={meId} name={t.common.savedMessages} size={42} saved />
            <div className="chat-item-body">
              <span className="chat-item-title">{t.common.savedMessages}</span>
            </div>
            {mark('saved')}
          </button>
        )}
        {chats.map((c) => (
          <button key={c.id} className="chat-item compact" onClick={() => tap(c.id)}>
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
            {mark(c.id)}
          </button>
        ))}
        {!chats.length && !showSaved && <div className="list-hint">{t.forward.noChats}</div>}
      </div>
    </Modal>
  );
}
