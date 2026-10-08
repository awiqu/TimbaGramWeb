import { X } from 'lucide-react';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { fileUrl } from '../lib/api';
import { fullName, messagePreview } from '../lib/format';
import { hideIncoming, useIncoming } from '../lib/incoming';
import { useStore } from '../store';
import { t } from '../strings';
import { Avatar } from './ui';

const SHOW_MS = 5000;

/**
 * A new message in a chat that is not open: a card at the top, the same as the invite to a duel. A tap opens the chat,
 * the cross (or five seconds) closes it. A chat opened by other means takes its card away.
 */
export function IncomingPopup({ activeChatId }: { activeChatId: number | null }) {
  const navigate = useNavigate();
  const { msg, seq } = useIncoming();
  const chat = useStore((s) => (msg ? s.chats[msg.chatId] : undefined));

  useEffect(() => {
    if (!msg) return;
    const timer = setTimeout(hideIncoming, SHOW_MS);
    return () => clearTimeout(timer);
  }, [msg, seq]);

  useEffect(() => {
    if (msg && activeChatId === msg.chatId) hideIncoming();
  }, [msg, activeChatId]);

  if (!msg || !chat || activeChatId === msg.chatId) return null;
  const group = chat.type !== 'private';
  const peer = chat.peer;
  const sender = msg.sender && group && chat.type === 'group' ? `${fullName(msg.sender)}: ` : '';
  const thumb = msg.attachments.find((a) => a.kind === 'photo' || (a.kind === 'video' && a.hasThumb));
  const open = () => {
    hideIncoming();
    navigate(msg.threadId ? `/c/${chat.id}/t/${msg.threadId}` : `/c/${chat.id}`);
  };
  return (
    <div className="pvp-popup msg-popup" role="alert" onClick={open}>
      <Avatar
        id={peer && !group ? peer.id : chat.id}
        name={chat.title}
        fileId={group ? chat.avatarFileId : peer?.avatarFileId}
        size={40}
      />
      <div className="pvp-popup-body">
        <b>{chat.title}</b>
        <small className="msg-popup-text">
          {sender}
          {thumb && <img className="preview-thumb" src={fileUrl(thumb.id, { thumb: thumb.hasThumb })} alt="" draggable={false} />}
          {messagePreview(msg)}
        </small>
      </div>
      <button
        className="icon-btn"
        onClick={(e) => {
          e.stopPropagation();
          hideIncoming();
        }}
        aria-label={t.common.close}
      >
        <X size={18} />
      </button>
    </div>
  );
}
