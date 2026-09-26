import type { ChatDTO, InvitePreview, UserDTO } from '@timba/shared';
import { APP_NAME } from '@timba/shared';
import { MessageCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router-dom';
import AdminPanel from '../components/AdminPanel';
import ChatView from '../components/ChatView';
import InfoPanel from '../components/InfoPanel';
import Sidebar from '../components/Sidebar';
import { Avatar, Modal } from '../components/ui';
import { get, post } from '../lib/api';
import { connectSocket, disconnectSocket, setNavigation } from '../lib/socket';
import { chatMembersLabel } from '../lib/format';
import { onServiceWorkerNavigate, registerServiceWorker, syncPush } from '../lib/push';
import { loadChats, loadFolders, setActiveChatGetter, toastError, ui, unreadTotal, upsertChat, useStore } from '../store';
import { t } from '../strings';

export default function MainPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const info = useStore((s) => s.info);
  const adminOpen = useStore((s) => s.adminOpen);

  const threadMatch = matchPath('/c/:chatId/t/:postId', location.pathname);
  const chatMatch = matchPath('/c/:chatId', location.pathname) ?? threadMatch;
  const chatId = chatMatch ? Number(chatMatch.params.chatId) || null : null;
  const threadId = threadMatch ? Number(threadMatch.params.postId) || undefined : undefined;
  const chatIdRef = useRef(chatId);
  chatIdRef.current = chatId;

  useEffect(() => {
    setNavigation(
      () => navigate('/', { replace: true }),
      () => chatIdRef.current,
    );
    setActiveChatGetter(() => chatIdRef.current);
    connectSocket();
    loadChats().catch(toastError);
    loadFolders().catch(() => {});
    void registerServiceWorker().then(() => syncPush());
    const offNav = onServiceWorkerNavigate((url) => navigate(url));
    return () => {
      offNav();
      disconnectSocket();
    };
  }, [navigate]);

  // unread counter in the tab title, like "(3) TimbaGram"
  const unread = useStore((s) => unreadTotal(s.chats));
  useEffect(() => {
    document.title = unread ? `(${unread > 99 ? '99+' : unread}) ${APP_NAME}` : APP_NAME;
  }, [unread]);
  useEffect(() => () => void (document.title = APP_NAME), []);

  useEffect(() => {
    ui.closeInfo();
  }, [chatId]);

  // /u/:username deep links
  useEffect(() => {
    const m = matchPath('/u/:username', location.pathname);
    if (!m) return;
    get<{ type: 'user'; user: UserDTO } | { type: 'group'; chat: ChatDTO }>(`/api/resolve/${m.params.username}`)
      .then(async (r) => {
        if (r.type === 'user') {
          const c = await post<ChatDTO>('/api/chats/private', { userId: r.user.id });
          upsertChat(c);
          navigate(`/c/${c.id}`, { replace: true });
        } else {
          upsertChat(r.chat);
          navigate(`/c/${r.chat.id}`, { replace: true });
        }
      })
      .catch((e) => {
        toastError(e);
        navigate('/', { replace: true });
      });
  }, [location.pathname, navigate]);

  const joinMatch = matchPath('/join/:token', location.pathname);

  return (
    <div className={`layout${chatId ? ' has-chat' : ''}${info && chatId ? ' has-info' : ''}`}>
      <Sidebar activeChatId={chatId} />
      <main className="main">
        {chatId ? (
          <ChatView key={chatId} chatId={chatId} threadId={threadId} />
        ) : (
          <div className="empty-main">
            <div className="empty-pill">
              <MessageCircle size={18} /> {t.main.selectChat}
            </div>
          </div>
        )}
      </main>
      {chatId && info && <InfoPanel chatId={chatId} />}
      {adminOpen && <AdminPanel />}
      {joinMatch && <JoinModal token={joinMatch.params.token!} />}
    </div>
  );
}

function JoinModal({ token }: { token: string }) {
  const navigate = useNavigate();
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const close = () => navigate('/', { replace: true });

  useEffect(() => {
    get<InvitePreview>(`/api/invite/${token}`)
      .then((p) => {
        if (p.isMember) navigate(`/c/${p.id}`, { replace: true });
        else setPreview(p);
      })
      .catch((e) => {
        toastError(e);
        close();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (!preview) return null;
  return (
    <Modal onClose={close} className="join-modal">
      <div className="join-preview">
        <Avatar id={preview.id} name={preview.title} fileId={preview.avatarFileId} size={96} />
        <h2>{preview.title}</h2>
        <div className="muted-text">{chatMembersLabel({ type: preview.type, memberCount: preview.memberCount })}</div>
        {preview.description && <p className="join-desc">{preview.description}</p>}
        <div className="row gap">
          <button className="btn text" onClick={close}>
            {t.common.cancel}
          </button>
          <button
            className="btn primary"
            onClick={async () => {
              try {
                const c = await post<ChatDTO>(`/api/invite/${token}`);
                upsertChat(c);
                navigate(`/c/${c.id}`, { replace: true });
              } catch (e) {
                toastError(e);
              }
            }}
          >
            {preview.type === 'channel' ? t.main.joinChannel : t.main.joinGroup}
          </button>
        </div>
      </div>
    </Modal>
  );
}
