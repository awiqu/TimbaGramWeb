import type { AdminRights, BanDTO, ChatDTO, GroupPermissions, MemberDTO, SearchResult, UserDTO } from '@timba/shared';
import { BOOST_MAX, SLOW_MODE_OPTIONS } from '@timba/shared';
import { Camera, Check, Search, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { del, get, patch, post } from '../lib/api';
import { fullName, lastSeen } from '../lib/format';
import { pickAndUploadPhoto } from '../lib/pick';
import { toast, toastError, upsertChat, useStore } from '../store';
import { Avatar, Modal, Spinner, Toggle } from './ui';
import { t } from '../strings';
import { UserName } from './UserName';

// ---------- user picker (search + multi select) ----------
export function UserPicker({
  selected,
  onToggle,
  exclude = [],
}: {
  selected: Map<number, UserDTO>;
  onToggle: (u: UserDTO) => void;
  exclude?: number[];
}) {
  const chats = useStore((s) => s.chats);
  const meId = useStore((s) => s.me?.id);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<UserDTO[] | null>(null);
  // the contacts come after the people of the recent private chats
  const [contacts, setContacts] = useState<UserDTO[]>([]);
  useEffect(() => {
    get<UserDTO[]>('/api/contacts').then(setContacts).catch(() => {});
  }, []);

  useEffect(() => {
    const qq = q.trim();
    if (!qq) {
      setFound(null);
      return;
    }
    let stale = false;
    const timer = setTimeout(() => {
      get<SearchResult>(`/api/search?q=${encodeURIComponent(qq)}`)
        .then((r) => !stale && setFound(r.users))
        .catch(() => {});
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q]);

  const fromChats = Object.values(chats)
    .filter((c) => c.type === 'private' && c.peer && c.peer.id !== meId)
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt)
    .map((c) => c.peer!);
  const recent = [
    ...fromChats,
    ...contacts
      .filter((u) => !fromChats.some((x) => x.id === u.id))
      .sort((a, b) => fullName(a).localeCompare(fullName(b), 'ru', { sensitivity: 'base' })),
  ];
  const list = (found ?? recent).filter((u) => u.id !== meId && !exclude.includes(u.id));

  return (
    <div className="user-picker">
      {selected.size > 0 && (
        <div className="chips">
          {[...selected.values()].map((u) => (
            <button key={u.id} className="chip" onClick={() => onToggle(u)}>
              <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={24} />
              {u.firstName || u.username}
              <span>×</span>
            </button>
          ))}
        </div>
      )}
      <div className="search-box inline">
        <Search size={18} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.group.searchUsers} />
      </div>
      <div className="picker-list">
        {!found && recent.length > 0 && <div className="list-section">{t.group.recent}</div>}
        {list.map((u) => (
          <button key={u.id} className="chat-item compact" onClick={() => onToggle(u)}>
            <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={42} />
            <div className="chat-item-body">
              <span className="chat-item-title"><UserName user={u} /></span>
              <span className="chat-item-preview">@{u.username}</span>
            </div>
            <span className={`select-dot${selected.has(u.id) ? ' on' : ''}`}>{selected.has(u.id) && <Check size={14} />}</span>
          </button>
        ))}
        {found && !list.length && <div className="list-hint">{t.common.nobodyFound}</div>}
        {!found && !recent.length && <div className="list-hint">{t.group.startTyping}</div>}
      </div>
    </div>
  );
}

export function AddMembersModal({ chat, exclude, onClose }: { chat: ChatDTO; exclude: number[]; onClose: () => void }) {
  const [selected, setSelected] = useState<Map<number, UserDTO>>(new Map());
  const toggle = (u: UserDTO) =>
    setSelected((s) => {
      const n = new Map(s);
      if (n.has(u.id)) n.delete(u.id);
      else n.set(u.id, u);
      return n;
    });
  return (
    <Modal
      title={chat.type === 'channel' ? t.group.addSubscribersTitle : t.group.addMembersTitle}
      onClose={onClose}
      className="picker-modal"
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            className="btn text"
            disabled={!selected.size}
            onClick={async () => {
              try {
                const r = await post<{ added: number; restricted: number }>(`/api/chats/${chat.id}/members`, {
                  userIds: [...selected.keys()],
                });
                toast(r.added ? t.group.added(r.added) : t.group.noneAdded);
                if (r.restricted) toast(t.privacy.restrictedInvite(r.restricted), 'error');
                onClose();
              } catch (e) {
                toastError(e);
              }
            }}
          >
            {t.group.add}
          </button>
        </>
      }
    >
      <UserPicker selected={selected} onToggle={toggle} exclude={exclude} />
    </Modal>
  );
}

// ---------- edit group ----------
export function GroupEditModal({ chat, onClose }: { chat: ChatDTO; onClose: () => void }) {
  const [title, setTitle] = useState(chat.title);
  const [description, setDescription] = useState(chat.description);
  const [avatar, setAvatar] = useState(chat.avatarFileId);
  const [isPublic, setIsPublic] = useState(chat.isPublic);
  const [publicUsername, setPublicUsername] = useState(chat.publicUsername ?? '');
  const [perms, setPerms] = useState<GroupPermissions>(chat.defaultPermissions);
  const [signMessages, setSignMessages] = useState(chat.signMessages);
  const [reactionsEnabled, setReactionsEnabled] = useState(chat.reactionsEnabled);
  const [commentsEnabled, setCommentsEnabled] = useState(chat.commentsEnabled);
  const [slowMode, setSlowMode] = useState(chat.slowMode);
  const [joinApproval, setJoinApproval] = useState(chat.joinApproval);
  const [busy, setBusy] = useState(false);
  const [boosting, setBoosting] = useState(false);
  const isChannel = chat.type === 'channel';
  const siteAdmin = useStore((s) => !!s.me?.isAdmin);

  async function save() {
    setBusy(true);
    try {
      const c = await patch<ChatDTO>(`/api/chats/${chat.id}`, {
        title,
        description,
        avatarFileId: avatar,
        isPublic,
        publicUsername: isPublic ? publicUsername : null,
        reactionsEnabled,
        joinApproval,
        ...(isChannel ? { signMessages, commentsEnabled } : { defaultPermissions: perms, slowMode }),
      });
      upsertChat(c);
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isChannel ? t.group.editChannelTitle : t.group.editTitle}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button className="btn text" disabled={busy || !title.trim()} onClick={save}>
            {t.common.save}
          </button>
        </>
      }
    >
      <div className="avatar-edit">
        <button
          className="avatar-upload"
          onClick={async () => {
            try {
              const f = await pickAndUploadPhoto();
              if (f) setAvatar(f.id);
            } catch (e) {
              toastError(e);
            }
          }}
        >
          <Avatar id={chat.id} name={title || '?'} fileId={avatar} size={96} />
          <span className="avatar-upload-icon">
            <Camera size={26} />
          </span>
        </button>
        {avatar && (
          <button className="btn text small" onClick={() => setAvatar(null)}>
            {t.common.removePhoto}
          </button>
        )}
      </div>
      <label className="field">
        <span>{t.group.name}</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={64} />
      </label>
      <label className="field">
        <span>{t.group.description}</span>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={255} rows={3} />
      </label>

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div>{isChannel ? t.group.publicChannel : t.group.public}</div>
            <small className="muted-text">
              {isChannel
                ? isPublic
                  ? t.group.publicChannelHint
                  : t.group.privateChannelHint
                : isPublic
                  ? t.group.publicHint
                  : t.group.privateHint}
            </small>
          </div>
          <Toggle checked={isPublic} onChange={setIsPublic} />
        </div>
        {isPublic && (
          <label className="field">
            <span>{t.group.publicLink}</span>
            <div className="input-prefix">
              <b>@</b>
              <input value={publicUsername} onChange={(e) => setPublicUsername(e.target.value.replace(/\s/g, ''))} placeholder="groupname" />
            </div>
          </label>
        )}
        {isPublic && (
          <div className="settings-row">
            <div>
              <div>{t.group.joinApproval}</div>
              <small className="muted-text">{t.group.joinApprovalHint}</small>
            </div>
            <Toggle checked={joinApproval} onChange={setJoinApproval} />
          </div>
        )}
      </div>

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div>{t.group.reactions}</div>
            <small className="muted-text">{t.group.reactionsHint}</small>
          </div>
          <Toggle checked={reactionsEnabled} onChange={setReactionsEnabled} />
        </div>
      </div>

      {isChannel ? (
        <div className="settings-group">
          <div className="settings-row">
            <div>
              <div>{t.group.signMessages}</div>
              <small className="muted-text">{t.group.signMessagesHint}</small>
            </div>
            <Toggle checked={signMessages} onChange={setSignMessages} />
          </div>
          <div className="settings-row">
            <div>
              <div>{t.group.comments}</div>
              <small className="muted-text">{t.group.commentsHint}</small>
            </div>
            <Toggle checked={commentsEnabled} onChange={setCommentsEnabled} />
          </div>
        </div>
      ) : (
        <div className="settings-group">
          <div className="settings-caption">{t.group.whatMembersCan}</div>
          {(Object.keys(t.perms) as (keyof GroupPermissions)[]).map((k) => (
            <div className="settings-row" key={k}>
              <span>{t.perms[k]}</span>
              <Toggle checked={perms[k]} onChange={(v) => setPerms({ ...perms, [k]: v })} />
            </div>
          ))}
          <div className="settings-caption">{t.extras.slowMode}</div>
          <div className="pill-row">
            {SLOW_MODE_OPTIONS.map((v) => (
              <button key={v} type="button" className={`pill${slowMode === v ? ' on' : ''}`} onClick={() => setSlowMode(v)}>
                {v ? t.extras.period(v) : t.extras.slowModeOff}
              </button>
            ))}
          </div>
          <small className="muted-text">{t.extras.slowModeHint}</small>
        </div>
      )}

      {isChannel && siteAdmin && (
        <div className="settings-group">
          <div className="settings-row">
            <div>
              <div>{t.admin.boostTitle}</div>
              <small className="muted-text">{t.admin.boostStats(chat.memberCount - chat.boostSubscribers, chat.boostSubscribers)}</small>
            </div>
            <button type="button" className="btn small" onClick={() => setBoosting(true)}>
              <TrendingUp size={14} /> {t.admin.boostButton}
            </button>
          </div>
        </div>
      )}
      {boosting && (
        <BoostModal
          chatId={chat.id}
          memberCount={chat.memberCount}
          boost={chat.boostSubscribers}
          onClose={() => setBoosting(false)}
        />
      )}
    </Modal>
  );
}

// ---------- channel subscriber boost (site admin) ----------
type BoostMode = 'add' | 'remove' | 'set';
const BOOST_QUICK = [100, 1000, 10000, 100000];

export function BoostModal({
  chatId,
  memberCount,
  boost,
  onClose,
  onDone,
}: {
  chatId: number;
  /** what everybody sees: real subscribers + boost */
  memberCount: number;
  boost: number;
  onClose: () => void;
  onDone?: (boost: number) => void;
}) {
  const [mode, setMode] = useState<BoostMode>('add');
  const [count, setCount] = useState('');
  const [busy, setBusy] = useState(false);
  const real = memberCount - boost;
  const n = Number(count) || 0;
  const next = Math.min(BOOST_MAX, Math.max(0, mode === 'set' ? n : mode === 'add' ? boost + n : boost - n));

  async function apply(body: { mode: 'add' | 'set'; count: number }) {
    setBusy(true);
    try {
      const r = await post<{ boostSubscribers: number }>(`/api/admin/groups/${chatId}/boost`, body);
      toast(t.admin.boostDone(r.boostSubscribers));
      onDone?.(r.boostSubscribers);
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  const modes: [BoostMode, string][] = [
    ['add', t.admin.boostAdd],
    ['remove', t.admin.boostRemove],
    ['set', t.admin.boostSet],
  ];
  return (
    <Modal
      title={t.admin.boostTitle}
      onClose={onClose}
      footer={
        <>
          {boost > 0 && (
            <button className="btn text danger" disabled={busy} onClick={() => void apply({ mode: 'set', count: 0 })}>
              {t.admin.boostReset}
            </button>
          )}
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            className="btn text"
            disabled={busy || (mode !== 'set' && !n) || next === boost}
            onClick={() => void apply(mode === 'set' ? { mode, count: n } : { mode: 'add', count: mode === 'add' ? n : -n })}
          >
            {t.admin.boostApply}
          </button>
        </>
      }
    >
      <div className="boost-stats">
        <b>{t.admin.boostTotal(real + next)}</b>
        <small className="muted-text">{t.admin.boostStats(real, next)}</small>
      </div>
      <div className="pill-row">
        {modes.map(([id, label]) => (
          <button key={id} type="button" className={`pill${mode === id ? ' on' : ''}`} onClick={() => setMode(id)}>
            {label}
          </button>
        ))}
      </div>
      <label className="field">
        <span>{t.admin.boostCount}</span>
        <input
          value={count}
          onChange={(e) => setCount(e.target.value.replace(/\D/g, '').slice(0, 8))}
          inputMode="numeric"
          placeholder="0"
          autoFocus
        />
      </label>
      <div className="pill-row">
        {BOOST_QUICK.map((v) => (
          <button key={v} type="button" className="pill" onClick={() => setCount(String(v))}>
            {v.toLocaleString('ru-RU')}
          </button>
        ))}
      </div>
      <small className="muted-text">{t.admin.boostHint}</small>
    </Modal>
  );
}

// ---------- admin rights ----------
export function AdminRightsModal({
  chat,
  member,
  onClose,
}: {
  chat: ChatDTO;
  member: MemberDTO;
  onClose: () => void;
}) {
  const isOwner = chat.me.role === 'owner' || useStore.getState().me?.isAdmin;
  const [rights, setRights] = useState<AdminRights>(
    member.role === 'admin'
      ? member.rights
      : {
          changeInfo: true,
          deleteMessages: true,
          banUsers: true,
          inviteUsers: true,
          pinMessages: true,
          addAdmins: false,
          postMessages: true,
          editMessages: true,
        },
  );
  const keys = chat.type === 'channel' ? t.rightsFor.channel : t.rightsFor.group;
  const [title, setTitle] = useState(member.customTitle);
  return (
    <Modal
      title={member.role === 'admin' ? t.group.rightsTitle : t.group.promoteTitle}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            className="btn text"
            onClick={async () => {
              try {
                await patch(`/api/chats/${chat.id}/members/${member.user.id}`, { role: 'admin', rights, customTitle: title });
                onClose();
              } catch (e) {
                toastError(e);
              }
            }}
          >
            {t.common.save}
          </button>
        </>
      }
    >
      <div className="member-head">
        <Avatar id={member.user.id} name={fullName(member.user)} fileId={member.user.avatarFileId} size={48} />
        <div>
          <b><UserName user={member.user} /></b>
          <div className="muted-text small">{lastSeen(member.user)}</div>
        </div>
      </div>
      <div className="settings-group">
        <div className="settings-caption">{t.group.whatAdminCan}</div>
        {keys.map((k) => (
          <div className="settings-row" key={k}>
            <span>{t.rights[k]}</span>
            <Toggle
              checked={rights[k]}
              disabled={!isOwner && !chat.me.rights[k]}
              onChange={(v) => setRights({ ...rights, [k]: v })}
            />
          </div>
        ))}
      </div>
      <label className="field">
        <span>{t.group.customTitle}</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={16} placeholder={t.group.customTitlePlaceholder} />
      </label>
    </Modal>
  );
}

// ---------- durations for mute / ban ----------
export function DurationModal({
  title,
  onPick,
  onClose,
  confirmLabel,
}: {
  title: string;
  onPick: (until: number | null) => void;
  onClose: () => void;
  confirmLabel: string;
}) {
  const options: [string, number | null][] = [
    [t.group.durations.hour, 3600_000],
    [t.group.durations.day, 86400_000],
    [t.group.durations.week, 7 * 86400_000],
    [t.group.durations.month, 30 * 86400_000],
    [t.group.durations.forever, null],
  ];
  const [pick, setPick] = useState<number | null>(null);
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            className="btn text danger"
            onClick={() => {
              onClose();
              onPick(pick === null ? null : Date.now() + pick);
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      {options.map(([label, v]) => (
        <label key={label} className="check-row">
          <input type="radio" name="dur" checked={pick === v} onChange={() => setPick(v)} />
          <span>{label}</span>
        </label>
      ))}
    </Modal>
  );
}

// ---------- banned list ----------
export function BansModal({ chat, onClose }: { chat: ChatDTO; onClose: () => void }) {
  const [bans, setBans] = useState<BanDTO[] | null>(null);
  const load = () => get<BanDTO[]>(`/api/chats/${chat.id}/bans`).then(setBans).catch(toastError);
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Modal title={t.group.bannedTitle} onClose={onClose} className="picker-modal">
      {!bans && <Spinner />}
      {bans && !bans.length && <div className="list-hint">{t.group.nobodyBanned}</div>}
      <div className="picker-list">
        {bans?.map((b) => (
          <div key={b.user.id} className="chat-item compact">
            <Avatar id={b.user.id} name={fullName(b.user)} fileId={b.user.avatarFileId} size={42} />
            <div className="chat-item-body">
              <span className="chat-item-title"><UserName user={b.user} /></span>
              <span className="chat-item-preview">
                {b.until ? t.common.until(new Date(b.until).toLocaleString(t.locale, { dateStyle: 'short', timeStyle: 'short' })) : t.common.forever}
              </span>
            </div>
            <button
              className="btn text small"
              onClick={async () => {
                try {
                  await del(`/api/chats/${chat.id}/bans/${b.user.id}`);
                  void load();
                } catch (e) {
                  toastError(e);
                }
              }}
            >
              {t.group.unban}
            </button>
          </div>
        ))}
      </div>
    </Modal>
  );
}
