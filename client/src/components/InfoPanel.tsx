import type { ChatDTO, FileDTO, MemberDTO, UserProfileDTO } from '@timba/shared';
import { AUTO_DELETE_OPTIONS, hasAdminPermission } from '@timba/shared';
import {
  ArrowLeft,
  AtSign,
  Ban,
  Banknote,
  BarChart3,
  Bot,
  Bell,
  Crown,
  Download,
  Eraser,
  Info,
  Link2,
  LogOut,
  Mail,
  MessageCircle,
  MicOff,
  Pencil,
  Phone,
  RefreshCw,
  Shield,
  ShieldCheck,
  Terminal,
  Timer,
  ShieldOff,
  Trash2,
  User,
  Users,
  UserMinus,
  UserPlus,
  UserX,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_BASE, del, fileUrl, get, patch, post, put } from '../lib/api';
import { startCall } from '../lib/call';
import { copyText } from '../lib/clipboard';
import { addContact, removeContact } from '../lib/contacts';
import { chatMembersLabel, duration, formatPhone, fullName, lastSeen, mutedUntilLabel } from '../lib/format';
import { openBankTransfer, setBlocked, setNotifications, toast, toastError, ui, upsertChat, useStore } from '../store';
import {
  AddMembersModal,
  AdminRightsModal,
  BansModal,
  DurationModal,
  GroupEditModal,
} from './GroupModals';
import MediaViewer from './MediaViewer';
import { ClearHistoryModal } from './ClearHistory';
import { DeleteChatModal } from './DeleteChat';
import { MuteMenu } from './MuteMenu';
import { InviteLinksModal, RequestsModal } from './Invites';
import { StatsModal } from './Stats';
import { FileRow } from './MessageBubble';
import { lazyNamed } from '../lib/lazy';
import { AddBotToGroupModal } from './BotKeyboard';
import { useBotInfo } from '../lib/bots';
import { RoundPlayer, VoicePlayer } from './Voice';
import { Avatar, Confirm, ContextMenu, type MenuItem, Spinner, Toggle } from './ui';
import { t } from '../strings';
import { useSwipeBack } from '../lib/swipeBack';
import { AwardsList, ProfileTags } from './Awards';
import { UserName } from './UserName';

// the admin's card of a user is loaded when it is opened
const AdminUserModal = lazyNamed(() => import('./AdminUser'), 'AdminUserModal');

export default function InfoPanel({ chatId }: { chatId: number }) {
  const info = useStore((s) => s.info);
  const chat = useStore((s) => s.chats[chatId]);
  const swipeRoot = useRef<HTMLElement>(null);
  useSwipeBack(swipeRoot, () => {
    if (info?.kind === 'user' && chat?.type !== 'private') ui.openInfo({ kind: 'chat' });
    else ui.closeInfo();
  }, !!info && !!chat, false, info?.kind === 'user' ? info.userId : 'chat');
  if (!info || !chat) return null;
  return (
    <aside ref={swipeRoot} className="info-panel">
      {info.kind === 'user' ? (
        <UserInfo userId={info.userId} chat={chat} back={chat.type !== 'private' ? () => ui.openInfo({ kind: 'chat' }) : undefined} />
      ) : chat.type === 'private' ? (
        <UserInfo userId={chat.peer!.id} chat={chat} />
      ) : (
        <GroupInfo chat={chat} />
      )}
    </aside>
  );
}

function PanelHead({ title, back, right }: { title: string; back?: () => void; right?: React.ReactNode }) {
  return (
    <div className="panel-head">
      {back ? (
        <button className="icon-btn" onClick={back}>
          <ArrowLeft size={22} />
        </button>
      ) : (
        <button className="icon-btn" onClick={ui.closeInfo}>
          <X size={22} />
        </button>
      )}
      <div className="panel-title">{title}</div>
      {right}
    </div>
  );
}

function NotificationsRow({ chat }: { chat: ChatDTO }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const row = useRef<HTMLDivElement>(null);
  if (!chat.me.isMember) return null;
  const on = !chat.me.notificationsMuted;
  const until = chat.me.notificationsMutedUntil;
  return (
    <div className="info-row" ref={row}>
      <Bell size={22} />
      <div className="info-row-main">
        <div>{t.info.notifications}</div>
        <small>{on ? t.info.notificationsOn : until ? t.sidebar.mutedUntil(mutedUntilLabel(until)) : t.info.notificationsOff}</small>
      </div>
      <Toggle
        checked={on}
        onChange={(v) => {
          // turning them off asks for how long, like in Telegram
          if (v) return void setNotifications(chat.id, false);
          const r = row.current!.getBoundingClientRect();
          setMenu({ x: r.right - 200, y: r.bottom });
        }}
      />
      {menu && <MuteMenu chatId={chat.id} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** Downloads the chat history as a text file (the server builds it in the viewer's time zone). */
function ExportRow({ chat }: { chat: ChatDTO }) {
  if (!chat.me.isMember) return null;
  return (
    <a className="info-row" href={`${API_BASE}/api/chats/${chat.id}/export?tz=${new Date().getTimezoneOffset()}`} download>
      <Download size={22} />
      <div>
        <div>{t.sidebar.exportChat}</div>
        <small>{t.sidebar.exportChatHint}</small>
      </div>
    </a>
  );
}

/** «Очистить историю» (for everybody when the person may, see ClearHistoryModal). */
function ClearRow({ chat }: { chat: ChatDTO }) {
  const [open, setOpen] = useState(false);
  if (!chat.me.isMember) return null;
  return (
    <>
      <button className="info-row" onClick={() => setOpen(true)}>
        <Eraser size={22} />
        <div>{t.sidebar.clearHistory}</div>
      </button>
      {open && <ClearHistoryModal chat={chat} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Auto-delete timer: either side of a private chat, admins with "change info" elsewhere. */
function AutoDeleteRow({ chat }: { chat: ChatDTO }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const allowed = chat.type === 'private' ? chat.me.isMember : chat.me.rights.changeInfo;
  if (!allowed) return null;
  const set = async (seconds: number | null) => {
    try {
      upsertChat(await put<ChatDTO>(`/api/chats/${chat.id}/auto-delete`, { seconds }));
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <>
      <button
        className="info-row"
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setMenu({ x: r.right - 200, y: r.bottom });
        }}
      >
        <Timer size={22} />
        <div className="info-row-main">
          <div>{t.extras.autoDelete}</div>
          <small>{chat.autoDelete ? t.extras.period(chat.autoDelete) : t.extras.autoDeleteOff}</small>
        </div>
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            { label: t.extras.autoDeleteOff, onClick: () => void set(null) },
            ...AUTO_DELETE_OPTIONS.map((v) => ({ label: t.extras.period(v), onClick: () => void set(v) })),
          ]}
        />
      )}
    </>
  );
}

/** «Общие группы»: a row that opens the list of groups both of you are in. */
function CommonGroups({ userId }: { userId: number }) {
  const [groups, setGroups] = useState<ChatDTO[]>([]);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    let alive = true;
    get<ChatDTO[]>(`/api/users/${userId}/common-chats`)
      .then((r) => alive && setGroups(r))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [userId]);
  if (!groups.length) return null;
  return (
    <>
      <button className="info-row" onClick={() => setOpen((v) => !v)}>
        <Users size={22} />
        <div>
          <div>{t.info.commonGroups(groups.length)}</div>
        </div>
      </button>
      {open &&
        groups.map((g) => (
          <button
            key={g.id}
            className="info-row"
            onClick={() => {
              upsertChat(g);
              navigate(`/c/${g.id}`);
            }}
          >
            <Avatar id={g.id} name={g.title} fileId={g.avatarFileId} size={32} />
            <div>
              <div className="break">{g.title}</div>
              <small>{chatMembersLabel(g)}</small>
            </div>
          </button>
        ))}
    </>
  );
}

function UserInfo({ userId, chat, back }: { userId: number; chat: ChatDTO; back?: () => void }) {
  const cached = useStore((s) => s.users[userId]);
  const meId = useStore((s) => s.me?.id);
  const iAmAdmin = useStore(
    (s) =>
      hasAdminPermission(s.me, 'users') ||
      hasAdminPermission(s.me, 'badges') ||
      hasAdminPermission(s.me, 'bank') ||
      hasAdminPermission(s.me, 'impersonate') ||
      hasAdminPermission(s.me, 'chats') ||
      hasAdminPermission(s.me, 'games') ||
      hasAdminPermission(s.me, 'manageAdmins'),
  );
  const impersonating = useStore((s) => !!s.me?.impersonator);
  const [user, setUser] = useState<UserProfileDTO | null>(null);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [manage, setManage] = useState(false);
  const [addToGroup, setAddToGroup] = useState(false);
  const profileRev = useStore((s) => s.profileRev);
  const contactsRev = useStore((s) => s.contactsRev);
  const navigate = useNavigate();

  const load = () =>
    get<UserProfileDTO>(`/api/users/${userId}`)
      .then((u) => setUser(u))
      .catch(toastError);
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, profileRev, contactsRev]);

  const toggleContact = async () => {
    if (!user) return;
    try {
      if (user.isContact) await removeContact(user);
      else await addContact(user);
      toast((user.isContact ? t.contacts.removedToast : t.contacts.addedToast)(fullName(user)));
    } catch (e) {
      toastError(e);
    }
  };

  const base = user ?? (cached ? { ...cached, blockedByMe: false } : null);
  const u = base ? { ...base, ...(cached ?? {}) } : null;
  const isPeerOfChat = chat.type === 'private' && chat.peer?.id === userId;
  const saved = userId === meId;
  // a bot: its commands and description instead of a phone and calls
  const isABot = !!u?.isBot;
  const botInfo = useBotInfo(userId, isABot);

  if (!u) {
    return (
      <>
        <PanelHead title={t.info.title} back={back} />
        <Spinner />
      </>
    );
  }
  return (
    <>
      <PanelHead title={t.info.title} back={back} />
      <div className="panel-scroll scroll">
        <div className="profile-hero">
          <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={120} saved={saved && isPeerOfChat} />
          <h2>
            {saved && isPeerOfChat ? t.common.savedMessages : <UserName user={u} size="0.95em" />}
          </h2>
          <ProfileTags tags={user?.tags} />
          {!saved && <div className={`muted-text${u.online ? ' accent' : ''}`}>{lastSeen(u)}</div>}
          {!saved && !impersonating && !user?.blockedByMe && !isABot && (
            <div className="profile-actions">
              <button onClick={() => void startCall(u, false)}>
                <Phone size={22} />
                <span>{t.call.call}</span>
              </button>
              <button onClick={() => void startCall(u, true)}>
                <Video size={22} />
                <span>{t.call.video}</span>
              </button>
            </div>
          )}
        </div>
        <div className="info-rows">
          <button className="info-row" onClick={async () => toast((await copyText(`@${u.username}`)) ? t.info.usernameCopied : t.common.copyFailed)}>
            <AtSign size={22} />
            <div>
              <div>@{u.username}</div>
              <small>{t.info.usernameLabel}</small>
            </div>
          </button>
          <button className="info-row" onClick={async () => toast((await copyText(`${location.origin}/u/${u.username}`)) ? t.info.profileLinkCopied : t.common.copyFailed)}>
            <Link2 size={22} />
            <div>
              <div className="break">{`${location.host}/u/${u.username}`}</div>
              <small>{t.info.profileLink}</small>
            </div>
          </button>
          {user?.phone && (
            <button className="info-row" onClick={async () => toast((await copyText(user.phone!)) ? t.info.phoneCopied : t.common.copyFailed)}>
              <Phone size={22} />
              <div>
                <div>{formatPhone(user.phone)}</div>
                <small>{t.info.phone}</small>
              </div>
            </button>
          )}
          {user?.email && (
            <button className="info-row" onClick={async () => toast((await copyText(user.email!)) ? 'Почта скопирована' : t.common.copyFailed)}>
              <Mail size={22} />
              <div>
                <div className="break">{user.email}</div>
                <small>Почта</small>
              </div>
            </button>
          )}
          {u.bio && (
            <div className="info-row">
              <Info size={22} />
              <div>
                <div className="pre-wrap">{u.bio}</div>
                <small>{isABot ? t.bots.about : t.info.bio}</small>
              </div>
            </div>
          )}
          {isABot && botInfo?.description && (
            <div className="info-row">
              <MessageCircle size={22} />
              <div>
                <div className="pre-wrap">{botInfo.description}</div>
                <small>{t.bots.description}</small>
              </div>
            </div>
          )}
          {isABot && botInfo && botInfo.commands.length > 0 && (
            <div className="info-row">
              <Terminal size={22} />
              <div>
                <div className="bot-info-commands">
                  {botInfo.commands.map((c) => (
                    <div key={c.command}>
                      <b>/{c.command}</b> — {c.description}
                    </div>
                  ))}
                </div>
                <small>{t.bots.commands}</small>
              </div>
            </div>
          )}
          {isABot && botInfo && (
            <div className="info-row">
              <Bot size={22} />
              <div>
                <div>{botInfo.privacyMode ? t.bots.privacyOn : t.bots.privacyOff}</div>
              </div>
            </div>
          )}
          {!saved && !isABot && !impersonating && user && <CommonGroups userId={userId} />}
          {!saved && !isABot && !impersonating && user && (
            <button className={`info-row${user.isContact ? '' : ' accent-text'}`} onClick={() => void toggleContact()}>
              {user.isContact ? <UserMinus size={22} /> : <UserPlus size={22} />}
              <div>{user.isContact ? t.contacts.removeFromContacts : t.contacts.addToContacts}</div>
            </button>
          )}
          {isPeerOfChat && !saved && <NotificationsRow chat={chat} />}
          {isPeerOfChat && <AutoDeleteRow chat={chat} />}
          {isPeerOfChat && <ExportRow chat={chat} />}
          {isPeerOfChat && <ClearRow chat={chat} />}
          {isABot && !impersonating && (
            <button className="info-row accent-text" onClick={() => setAddToGroup(true)}>
              <UserPlus size={22} />
              <div>{t.bots.addToGroup}</div>
            </button>
          )}
          {!saved && !isABot && (
            <button
              className="info-row"
              onClick={() => {
                openBankTransfer(u);
                // on a phone the settings live where the chat is shown
                if (matchMedia('(max-width: 767px)').matches) navigate('/');
              }}
            >
              <Banknote size={22} />
              <div>{t.bank.sendTo}</div>
            </button>
          )}
          {!isPeerOfChat && (
            <button
              className="info-row"
              onClick={async () => {
                try {
                  const c = await post<ChatDTO>('/api/chats/private', { userId: u.id });
                  upsertChat(c);
                  navigate(`/c/${c.id}`);
                } catch (e) {
                  toastError(e);
                }
              }}
            >
              <MessageCircle size={22} />
              <div>
                <div>{t.info.writeMessage}</div>
              </div>
            </button>
          )}
        </div>
        <AwardsList awards={user?.awards} />
        {isPeerOfChat && <SharedMedia chatId={chat.id} />}
        {!saved && iAmAdmin && (
          <div className="info-rows">
            <button className="info-row accent-text" onClick={() => setManage(true)}>
              <ShieldCheck size={22} />
              <div>{t.admin.profileActions}</div>
            </button>
          </div>
        )}
        {!saved && user && (
          <div className="info-rows danger-rows">
            <button
              className={`info-row${user.blockedByMe ? '' : ' danger'}`}
              onClick={async () => {
                if (!user.blockedByMe) return setConfirmBlock(true);
                if (await setBlocked(user.id, false)) void load();
              }}
            >
              <UserX size={22} />
              <div>{isABot ? (user.blockedByMe ? t.bots.unblock : t.bots.block) : user.blockedByMe ? t.privacy.unblock : t.privacy.block}</div>
            </button>
            {chat.type === 'private' && chat.peer?.id === userId && (
              <button className="info-row danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={22} />
                <div>{t.sidebar.deleteChat}</div>
              </button>
            )}
          </div>
        )}
      </div>
      {manage && (
        <Suspense fallback={null}>
          <AdminUserModal userId={userId} onClose={() => setManage(false)} onChanged={() => void load()} />
        </Suspense>
      )}
      {confirmDelete && <DeleteChatModal chat={chat} onClose={() => setConfirmDelete(false)} />}
      {addToGroup && u && <AddBotToGroupModal bot={u} onClose={() => setAddToGroup(false)} />}
      {confirmBlock && user && (
        <Confirm
          title={t.privacy.blockTitle}
          text={t.privacy.blockText(fullName(user))}
          confirmLabel={t.privacy.block}
          danger
          onClose={() => setConfirmBlock(false)}
          onConfirm={async () => {
            if (await setBlocked(user.id, true)) void load();
          }}
        />
      )}
    </>
  );
}

interface SharedItem {
  messageId: number;
  senderId: number | null;
  createdAt: number;
  file: FileDTO;
}

function SharedMedia({ chatId, extraTab }: { chatId: number; extraTab?: { label: string; node: React.ReactNode } }) {
  const [tab, setTab] = useState<'extra' | 'media' | 'file' | 'voice'>(extraTab ? 'extra' : 'media');
  const [items, setItems] = useState<SharedItem[] | null>(null);
  const [viewer, setViewer] = useState<number | null>(null);

  useEffect(() => {
    if (tab === 'extra') return;
    setItems(null);
    get<SharedItem[]>(`/api/chats/${chatId}/media?kind=${tab}`)
      .then(setItems)
      .catch(toastError);
  }, [tab, chatId]);

  return (
    <div className="shared">
      <div className="tabs">
        {extraTab && (
          <button className={tab === 'extra' ? 'on' : ''} onClick={() => setTab('extra')}>
            {extraTab.label}
          </button>
        )}
        <button className={tab === 'media' ? 'on' : ''} onClick={() => setTab('media')}>
          {t.info.media}
        </button>
        <button className={tab === 'file' ? 'on' : ''} onClick={() => setTab('file')}>
          {t.info.files}
        </button>
        <button className={tab === 'voice' ? 'on' : ''} onClick={() => setTab('voice')}>
          {t.voice.tab}
        </button>
      </div>
      {tab === 'extra' && extraTab?.node}
      {tab !== 'extra' && !items && <Spinner />}
      {tab !== 'extra' && items && !items.length && (
        <div className="list-hint">{tab === 'media' ? t.info.noMedia : tab === 'voice' ? t.voice.noVoice : t.info.noFiles}</div>
      )}
      {tab === 'voice' && items && (
        <div className="shared-files">
          {items.map((it) =>
            it.file.kind === 'round' ? (
              <div key={`${it.messageId}-${it.file.id}`} className="shared-round">
                <RoundPlayer f={it.file} />
              </div>
            ) : (
              <VoicePlayer key={`${it.messageId}-${it.file.id}`} f={it.file} mine={false} />
            ),
          )}
        </div>
      )}
      {tab === 'media' && items && (
        <div className="shared-grid">
          {items.map((it, i) => (
            <button key={`${it.messageId}-${it.file.id}`} className="shared-cell" onClick={() => setViewer(i)}>
              {it.file.kind === 'photo' ? (
                <img src={fileUrl(it.file.id, { thumb: it.file.hasThumb })} alt="" loading="lazy" decoding="async" />
              ) : (
                <>
                  {it.file.hasThumb ? (
                    <img src={fileUrl(it.file.id, { thumb: true })} alt="" loading="lazy" decoding="async" />
                  ) : (
                    <video src={`${fileUrl(it.file.id)}#t=0.1`} preload="metadata" muted playsInline />
                  )}
                  <span className="media-badge">{duration(it.file.duration) || t.info.video}</span>
                </>
              )}
            </button>
          ))}
        </div>
      )}
      {tab === 'file' && items && (
        <div className="shared-files">
          {items.map((it) => (
            <FileRow key={`${it.messageId}-${it.file.id}`} f={it.file} />
          ))}
        </div>
      )}
      {viewer !== null && items && (
        <MediaViewer
          files={items.map((x) => x.file)}
          index={viewer}
          meta={items.map((x) => ({ senderId: x.senderId, at: x.createdAt, chatId, messageId: x.messageId }))}
          onClose={() => setViewer(null)}
        />
      )}
    </div>
  );
}

function GroupInfo({ chat }: { chat: ChatDTO }) {
  const me = useStore((s) => s.me)!;
  const version = useStore((s) => s.membersVersion[chat.id] ?? 0);
  const users = useStore((s) => s.users);
  const [members, setMembers] = useState<MemberDTO[] | null>(null);
  const [modal, setModal] = useState<
    | { kind: 'edit' | 'add' | 'bans' | 'leave' | 'delete' | 'takeOwner' | 'invites' | 'requests' | 'stats' }
    | { kind: 'rights' | 'mute' | 'ban' | 'kick' | 'transfer'; member: MemberDTO }
    | null
  >(null);
  const [menu, setMenu] = useState<{ x: number; y: number; member: MemberDTO } | null>(null);
  const navigate = useNavigate();

  const isChannel = chat.type === 'channel';
  const canSeeMembers = chat.me.canSeeMembers;

  useEffect(() => {
    if (!canSeeMembers) return;
    get<MemberDTO[]>(`/api/chats/${chat.id}/members`).then(setMembers).catch(toastError);
  }, [chat.id, version, canSeeMembers]);

  const r = chat.me.rights;
  const superGroup = hasAdminPermission(me, 'supergroup');
  const canSeeGroupStats = superGroup || hasAdminPermission(me, 'groups');
  const iAmOwner = chat.me.role === 'owner' || superGroup;
  const link = chat.isPublic && chat.publicUsername
    ? `${location.origin}/u/${chat.publicUsername}`
    : chat.inviteToken
      ? `${location.origin}/join/${chat.inviteToken}`
      : null;

  const canActOn = (m: MemberDTO) => {
    if (m.user.id === me.id) return false;
    if (superGroup) return true;
    if (m.role === 'owner') return false;
    if (chat.me.role === 'owner') return true;
    return chat.me.role === 'admin' && m.role === 'member';
  };

  function memberMenu(m: MemberDTO): MenuItem[] {
    const out: MenuItem[] = [
      { label: t.info.openProfile, icon: <User size={18} />, onClick: () => ui.openInfo({ kind: 'user', userId: m.user.id }) },
    ];
    if (m.user.id !== me.id) {
      out.push({
        label: t.info.writeMessage,
        icon: <MessageCircle size={18} />,
        onClick: async () => {
          try {
            const c = await post<ChatDTO>('/api/chats/private', { userId: m.user.id });
            upsertChat(c);
            navigate(`/c/${c.id}`);
          } catch (e) {
            toastError(e);
          }
        },
      });
    }
    if (canActOn(m)) {
      if (r.addAdmins && m.role !== 'owner') {
        if (m.role === 'member') {
          out.push({ label: t.info.promote, icon: <Shield size={18} />, onClick: () => setModal({ kind: 'rights', member: m }) });
        } else {
          out.push({ label: t.info.editRights, icon: <Shield size={18} />, onClick: () => setModal({ kind: 'rights', member: m }) });
          out.push({
            label: t.info.demote,
            icon: <ShieldOff size={18} />,
            onClick: () => patch(`/api/chats/${chat.id}/members/${m.user.id}`, { role: 'member' }).catch(toastError),
          });
        }
      }
      if (r.banUsers) {
        if (isChannel) {
          // subscribers cannot write anyway: no mute in channels
        } else if (m.mutedUntil) {
          out.push({
            label: t.info.unmute,
            icon: <Volume2 size={18} />,
            onClick: () => post(`/api/chats/${chat.id}/members/${m.user.id}/unmute`).catch(toastError),
          });
        } else {
          out.push({ label: t.info.mute, icon: <MicOff size={18} />, onClick: () => setModal({ kind: 'mute', member: m }) });
        }
        out.push({ label: t.info.kick, icon: <UserMinus size={18} />, danger: true, onClick: () => setModal({ kind: 'kick', member: m }) });
        out.push({ label: t.info.ban, icon: <Ban size={18} />, danger: true, onClick: () => setModal({ kind: 'ban', member: m }) });
      }
      if (iAmOwner && m.role !== 'owner') {
        out.push({ label: t.info.transfer, icon: <Crown size={18} />, danger: true, onClick: () => setModal({ kind: 'transfer', member: m }) });
      }
    }
    return out;
  }

  const membersNode = (
    <div className="members">
      {chat.me.canInvite && chat.me.isMember && (
        <button className="info-row accent-row" onClick={() => setModal({ kind: 'add' })}>
          <UserPlus size={22} />
          <div>{isChannel ? t.info.addSubscribers : t.info.addMembers}</div>
        </button>
      )}
      {!members && <Spinner />}
      {members?.map((m) => {
        // the one looking at the list is here right now
        const u = { ...m.user, ...(users[m.user.id] ?? {}), ...(m.user.id === me.id ? { online: true } : {}) };
        return (
          <button
            key={m.user.id}
            className="chat-item compact"
            onClick={(e) => setMenu({ x: e.clientX, y: e.clientY, member: m })}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, member: m });
            }}
          >
            <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={42} online={u.online} />
            <div className="chat-item-body">
              <span className="chat-item-title">
                <UserName user={u} />
                {m.mutedUntil && <MicOff size={13} className="muted-icon" />}
              </span>
              <span className={`chat-item-preview${u.online ? ' accent' : ''}`}>{lastSeen(u)}</span>
            </div>
            {m.role !== 'member' && (
              <span className="role-tag">{m.role === 'owner' ? t.info.roleOwner : m.customTitle || t.info.roleAdmin}</span>
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      <PanelHead
        title={isChannel ? t.info.channelTitle : t.info.groupTitle}
        right={
          r.changeInfo ? (
            <button className="icon-btn" onClick={() => setModal({ kind: 'edit' })} aria-label={t.info.edit}>
              <Pencil size={20} />
            </button>
          ) : undefined
        }
      />
      <div className="panel-scroll scroll">
        <div className="profile-hero">
          <Avatar id={chat.id} name={chat.title} fileId={chat.avatarFileId} size={120} />
          <h2>{chat.title}</h2>
          <div className="muted-text">
            {chatMembersLabel(chat)}
            {!isChannel && chat.onlineCount > 0 ? t.info.online(chat.onlineCount) : ''}
          </div>
        </div>
        <div className="info-rows">
          {chat.description && (
            <div className="info-row">
              <Info size={22} />
              <div>
                <div className="pre-wrap">{chat.description}</div>
                <small>{t.info.description}</small>
              </div>
            </div>
          )}
          {link && (
            <div className="info-row">
              <Link2 size={22} />
              <button className="info-row-main" onClick={async () => toast((await copyText(link)) ? t.info.linkCopied : t.common.copyFailed)}>
                <div className="break">{chat.isPublic ? `@${chat.publicUsername}` : link}</div>
                <small>{chat.isPublic ? t.info.publicLinkHint : t.info.inviteLinkHint}</small>
              </button>
              {!chat.isPublic && r.inviteUsers && (
                <button
                  className="icon-btn"
                  aria-label={t.info.resetLink}
                  onClick={async () => {
                    try {
                      upsertChat(await post<ChatDTO>(`/api/chats/${chat.id}/invite/reset`));
                      toast(t.info.linkReset);
                    } catch (e) {
                      toastError(e);
                    }
                  }}
                >
                  <RefreshCw size={18} />
                </button>
              )}
            </div>
          )}
          {r.inviteUsers && (chat.me.isMember || superGroup) && (
            <button className="info-row" onClick={() => setModal({ kind: 'invites' })}>
              <Link2 size={22} />
              <div>
                <div>{t.invites.manage}</div>
                <small>{t.invites.manageHint}</small>
              </div>
            </button>
          )}
          {chat.pendingRequests > 0 && (
            <button className="info-row" onClick={() => setModal({ kind: 'requests' })}>
              <UserPlus size={22} />
              <div>{t.invites.requestsBar(chat.pendingRequests)}</div>
            </button>
          )}
          {(chat.me.role === 'owner' || chat.me.role === 'admin' || canSeeGroupStats) && (
            <button className="info-row" onClick={() => setModal({ kind: 'stats' })}>
              <BarChart3 size={22} />
              <div>{t.stats.menu}</div>
            </button>
          )}
          <NotificationsRow chat={chat} />
          <AutoDeleteRow chat={chat} />
          <ExportRow chat={chat} />
          <ClearRow chat={chat} />
          {superGroup && chat.me.role !== 'owner' && (
            <button className="info-row accent-row" onClick={() => setModal({ kind: 'takeOwner' })}>
              <Crown size={22} />
              <div>{isChannel ? t.info.becomeChannelOwner : t.info.becomeOwner}</div>
            </button>
          )}
          {r.banUsers && (
            <button className="info-row" onClick={() => setModal({ kind: 'bans' })}>
              <Ban size={22} />
              <div>{t.info.banned}</div>
            </button>
          )}
        </div>

        <SharedMedia
          chatId={chat.id}
          extraTab={canSeeMembers ? { label: isChannel ? t.info.subscribers : t.info.members, node: membersNode } : undefined}
        />

        <div className="info-rows danger-rows">
          {chat.me.isMember && (
            <button className="info-row danger" onClick={() => setModal({ kind: 'leave' })}>
              <LogOut size={22} />
              <div>{isChannel ? t.info.leaveChannel : t.info.leaveGroup}</div>
            </button>
          )}
          {iAmOwner && (
            <button className="info-row danger" onClick={() => setModal({ kind: 'delete' })}>
              <Trash2 size={22} />
              <div>{isChannel ? t.info.deleteChannel : t.info.deleteGroup}</div>
            </button>
          )}
        </div>
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={memberMenu(menu.member)} onClose={() => setMenu(null)} />}
      {modal?.kind === 'edit' && <GroupEditModal chat={chat} onClose={() => setModal(null)} />}
      {modal?.kind === 'add' && (
        <AddMembersModal chat={chat} exclude={members?.map((m) => m.user.id) ?? []} onClose={() => setModal(null)} />
      )}
      {modal?.kind === 'bans' && <BansModal chat={chat} onClose={() => setModal(null)} />}
      {modal?.kind === 'invites' && <InviteLinksModal chat={chat} onClose={() => setModal(null)} />}
      {modal?.kind === 'requests' && <RequestsModal chat={chat} onClose={() => setModal(null)} />}
      {modal?.kind === 'stats' && <StatsModal chat={chat} onClose={() => setModal(null)} />}
      {modal?.kind === 'rights' && <AdminRightsModal chat={chat} member={modal.member} onClose={() => setModal(null)} />}
      {modal?.kind === 'mute' && (
        <DurationModal
          title={t.info.muteTitle(fullName(modal.member.user))}
          confirmLabel={t.info.muteConfirm}
          onClose={() => setModal(null)}
          onPick={(until) => post(`/api/chats/${chat.id}/members/${modal.member.user.id}/mute`, { until }).catch(toastError)}
        />
      )}
      {modal?.kind === 'ban' && (
        <DurationModal
          title={t.info.banTitle(fullName(modal.member.user))}
          confirmLabel={t.info.banConfirm}
          onClose={() => setModal(null)}
          onPick={(until) => post(`/api/chats/${chat.id}/members/${modal.member.user.id}/ban`, { until }).catch(toastError)}
        />
      )}
      {modal?.kind === 'kick' && (
        <Confirm
          title={t.info.kickTitle}
          text={isChannel ? t.info.channelKickText(fullName(modal.member.user)) : t.info.kickText(fullName(modal.member.user))}
          confirmLabel={t.info.kickConfirm}
          danger
          onClose={() => setModal(null)}
          onConfirm={() => post(`/api/chats/${chat.id}/members/${modal.member.user.id}/kick`).catch(toastError)}
        />
      )}
      {modal?.kind === 'transfer' && (
        <Confirm
          title={t.info.transferTitle}
          text={
            isChannel ? t.info.channelTransferText(fullName(modal.member.user)) : t.info.transferText(fullName(modal.member.user))
          }
          confirmLabel={t.info.transferConfirm}
          danger
          onClose={() => setModal(null)}
          onConfirm={() => post(`/api/chats/${chat.id}/transfer`, { userId: modal.member.user.id }).catch(toastError)}
        />
      )}
      {modal?.kind === 'takeOwner' && (
        <Confirm
          title={t.info.becomeOwnerTitle}
          text={t.info.becomeOwnerText(chat.title)}
          confirmLabel={t.info.becomeOwnerTitle}
          onClose={() => setModal(null)}
          onConfirm={async () => {
            try {
              await post(`/api/chats/${chat.id}/transfer`, { userId: me.id });
              toast(t.info.becomeOwnerDone);
            } catch (e) {
              toastError(e);
            }
          }}
        />
      )}
      {modal?.kind === 'leave' && (
        <Confirm
          title={t.info.leaveTitle}
          text={
            isChannel
              ? t.info.channelLeaveText(chat.title, chat.me.role === 'owner')
              : t.info.leaveText(chat.title, chat.me.role === 'owner')
          }
          confirmLabel={t.info.leaveConfirm}
          danger
          onClose={() => setModal(null)}
          onConfirm={async () => {
            try {
              await post(`/api/chats/${chat.id}/leave`);
              navigate('/');
            } catch (e) {
              toastError(e);
            }
          }}
        />
      )}
      {modal?.kind === 'delete' && (
        <Confirm
          title={t.info.deleteTitle}
          text={isChannel ? t.info.channelDeleteText(chat.title) : t.info.deleteText(chat.title)}
          confirmLabel={t.common.delete}
          danger
          onClose={() => setModal(null)}
          onConfirm={async () => {
            try {
              await del(`/api/chats/${chat.id}`);
              navigate('/');
            } catch (e) {
              toastError(e);
            }
          }}
        />
      )}
    </>
  );
}
