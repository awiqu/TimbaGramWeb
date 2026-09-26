import type { AdminGroupDTO, AdminStats, AdminUserDTO, AppStatus, ChatDTO } from '@timba/shared';
import { Ban, BarChart3, LogOut, Megaphone, MessageCircle, Search, Settings2, ShieldCheck, Users, UsersRound, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { get, post, put } from '../lib/api';
import { fileSize, fullName, lastSeen } from '../lib/format';
import { toast, toastError, ui, upsertChat, useStore } from '../store';
import { Avatar, Confirm, Modal, Spinner, Toggle } from './ui';
import { t } from '../strings';

type Tab = 'stats' | 'users' | 'groups' | 'system';

export default function AdminPanel() {
  const [tab, setTab] = useState<Tab>('stats');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && ui.setAdminOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const tabs: [Tab, string, React.ReactNode][] = [
    ['stats', t.admin.tabStats, <BarChart3 size={18} key="a" />],
    ['users', t.admin.tabUsers, <Users size={18} key="b" />],
    ['groups', t.admin.tabGroups, <UsersRound size={18} key="c" />],
    ['system', t.admin.tabSystem, <Settings2 size={18} key="d" />],
  ];
  return createPortal(
    <div className="admin-overlay">
      <div className="admin">
        <div className="admin-head">
          <ShieldCheck size={24} className="accent" />
          <h2>{t.admin.title}</h2>
          <button className="icon-btn" onClick={() => ui.setAdminOpen(false)} aria-label={t.common.close}>
            <X size={22} />
          </button>
        </div>
        <div className="admin-tabs">
          {tabs.map(([id, label, icon]) => (
            <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>
        <div className="admin-body scroll">
          {tab === 'stats' && <StatsTab />}
          {tab === 'users' && <UsersTab />}
          {tab === 'groups' && <GroupsTab />}
          {tab === 'system' && <SystemTab />}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function StatsTab() {
  const [s, setS] = useState<AdminStats | null>(null);
  useEffect(() => {
    get<AdminStats>('/api/admin/stats').then(setS).catch(toastError);
  }, []);
  if (!s) return <Spinner />;
  const cards: [string, string | number][] = [
    [t.admin.statUsers, s.users],
    [t.admin.statOnline, s.online],
    [t.admin.statBanned, s.bannedUsers],
    [t.admin.statGroups, s.groups],
    [t.admin.statChannels, s.channels],
    [t.admin.statPrivate, s.privateChats],
    [t.admin.statMessages, s.messages],
    [t.admin.statFiles, s.files],
    [t.admin.statStorage, fileSize(s.filesBytes)],
  ];
  return (
    <div className="stat-grid">
      {cards.map(([label, value]) => (
        <div key={label} className="stat-card">
          <b>{value}</b>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

function UsersTab() {
  const [q, setQ] = useState('');
  const [list, setList] = useState<AdminUserDTO[] | null>(null);
  const [banTarget, setBanTarget] = useState<AdminUserDTO | null>(null);
  const [logoutTarget, setLogoutTarget] = useState<AdminUserDTO | null>(null);
  const navigate = useNavigate();

  const load = () =>
    get<AdminUserDTO[]>(`/api/admin/users?q=${encodeURIComponent(q)}`).then(setList).catch(toastError);
  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <>
      <div className="search-box inline">
        <Search size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.admin.searchUsers} />
      </div>
      {!list && <Spinner />}
      <div className="admin-list">
        {list?.map((u) => (
          <div key={u.id} className={`admin-row${u.isBanned ? ' banned' : ''}`}>
            <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={42} online={u.online} />
            <div className="admin-row-body">
              <b>{fullName(u)}</b>
              <small>
                @{u.username} · {u.isBanned ? t.admin.bannedLabel(u.banReason) : lastSeen(u)}
              </small>
            </div>
            <div className="admin-actions">
              <button
                className="icon-btn"
                title={t.admin.write}
                onClick={async () => {
                  try {
                    const c = await post<ChatDTO>('/api/chats/private', { userId: u.id });
                    upsertChat(c);
                    ui.setAdminOpen(false);
                    navigate(`/c/${c.id}`);
                  } catch (e) {
                    toastError(e);
                  }
                }}
              >
                <MessageCircle size={18} />
              </button>
              {u.username !== 'admin' && (
                <>
                  <button className="icon-btn" title={t.admin.endSessions} onClick={() => setLogoutTarget(u)}>
                    <LogOut size={18} />
                  </button>
                  {u.isBanned ? (
                    <button
                      className="btn small"
                      onClick={async () => {
                        try {
                          await post(`/api/admin/users/${u.id}/unban`);
                          toast(t.admin.unbanned(u.username));
                          void load();
                        } catch (e) {
                          toastError(e);
                        }
                      }}
                    >
                      {t.admin.unbanButton}
                    </button>
                  ) : (
                    <button className="btn small danger-outline" onClick={() => setBanTarget(u)}>
                      <Ban size={14} /> {t.admin.banButton}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
        {list && !list.length && <div className="list-hint">{t.common.nobodyFound}</div>}
      </div>
      {banTarget && <BanModal user={banTarget} onClose={() => setBanTarget(null)} onDone={load} />}
      {logoutTarget && (
        <Confirm
          title={t.admin.endSessionsTitle}
          text={t.admin.endSessionsText(logoutTarget.username)}
          confirmLabel={t.admin.endSessionsConfirm}
          danger
          onClose={() => setLogoutTarget(null)}
          onConfirm={() =>
            post(`/api/admin/users/${logoutTarget.id}/logout`)
              .then(() => toast(t.admin.sessionsEnded))
              .catch(toastError)
          }
        />
      )}
    </>
  );
}

function BanModal({ user, onClose, onDone }: { user: AdminUserDTO; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <Modal
      title={t.admin.banTitle(user.username)}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            className="btn text danger"
            onClick={async () => {
              try {
                await post(`/api/admin/users/${user.id}/ban`, { reason });
                toast(t.admin.banned(user.username));
                onClose();
                onDone();
              } catch (e) {
                toastError(e);
              }
            }}
          >
            {t.admin.banConfirm}
          </button>
        </>
      }
    >
      <p className="muted-text">{t.admin.banText}</p>
      <label className="field">
        <span>{t.admin.banReason}</span>
        <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
      </label>
    </Modal>
  );
}

function GroupsTab() {
  const [q, setQ] = useState('');
  const [list, setList] = useState<AdminGroupDTO[] | null>(null);
  const navigate = useNavigate();
  useEffect(() => {
    const timer = setTimeout(() => {
      get<AdminGroupDTO[]>(`/api/admin/groups?q=${encodeURIComponent(q)}`).then(setList).catch(toastError);
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <>
      <div className="search-box inline">
        <Search size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.admin.searchGroups} />
      </div>
      <p className="muted-text small">
        {t.admin.groupsHint}
      </p>
      {!list && <Spinner />}
      <div className="admin-list">
        {list?.map((g) => (
          <div key={g.id} className="admin-row">
            <Avatar id={g.id} name={g.title} fileId={g.avatarFileId} size={42} />
            <div className="admin-row-body">
              <b className="row-title">
                {g.type === 'channel' && <Megaphone size={14} className="title-icon" />}
                {g.title}
              </b>
              <small>
                {g.isPublic
                  ? `${g.type === 'channel' ? `${t.admin.channelPublic} ` : ''}@${g.publicUsername}`
                  : g.type === 'channel'
                    ? t.admin.channelPrivate
                    : t.admin.groupPrivate}{' '}
                · {t.admin.groupStats(g.memberCount, g.messageCount)}
                {g.owner ? t.admin.groupOwner(g.owner.username) : ''}
              </small>
            </div>
            <button
              className="btn small"
              onClick={async () => {
                try {
                  upsertChat(await get<ChatDTO>(`/api/chats/${g.id}`));
                  ui.setAdminOpen(false);
                  navigate(`/c/${g.id}`);
                } catch (e) {
                  toastError(e);
                }
              }}
            >
              {t.admin.open}
            </button>
          </div>
        ))}
        {list && !list.length && <div className="list-hint">{t.admin.noGroups}</div>}
      </div>
    </>
  );
}

function SystemTab() {
  const [s, setS] = useState<AppStatus | null>(null);
  const [message, setMessage] = useState('');
  const [maxMb, setMaxMb] = useState(100);
  const [confirmMaint, setConfirmMaint] = useState(false);

  useEffect(() => {
    get<AppStatus>('/api/admin/settings')
      .then((st) => {
        setS(st);
        setMessage(st.maintenanceMessage);
        setMaxMb(st.maxUploadMb);
      })
      .catch(toastError);
  }, []);

  async function save(patch: Partial<AppStatus>) {
    try {
      const st = await put<AppStatus>('/api/admin/settings', patch);
      setS(st);
      useStore.setState({ status: st });
      toast(t.common.saved);
    } catch (e) {
      toastError(e);
    }
  }

  if (!s) return <Spinner />;
  return (
    <div className="system-tab">
      <div className={`settings-group${s.maintenance ? ' alert' : ''}`}>
        <div className="settings-row">
          <div>
            <div>
              <b>{t.admin.maintenance}</b>
            </div>
            <small className="muted-text">
              {t.admin.maintenanceHint}
            </small>
          </div>
          <Toggle checked={s.maintenance} onChange={(v) => (v ? setConfirmMaint(true) : void save({ maintenance: false }))} />
        </div>
        <label className="field">
          <span>{t.admin.maintenanceMessage}</span>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2} maxLength={500} />
        </label>
        <button className="btn small" disabled={message === s.maintenanceMessage} onClick={() => save({ maintenanceMessage: message })}>
          {t.admin.saveMessage}
        </button>
      </div>

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div>{t.admin.registrationOpen}</div>
            <small className="muted-text">{t.admin.registrationHint}</small>
          </div>
          <Toggle checked={s.registrationOpen} onChange={(v) => save({ registrationOpen: v })} />
        </div>
      </div>

      <div className="settings-group">
        <label className="field">
          <span>{t.admin.maxUpload}</span>
          <input type="number" min={1} max={4096} value={maxMb} onChange={(e) => setMaxMb(Number(e.target.value))} />
        </label>
        <button
          className="btn small"
          disabled={maxMb === s.maxUploadMb || maxMb < 1 || maxMb > 4096}
          onClick={() => save({ maxUploadMb: Math.round(maxMb) })}
        >
          {t.admin.apply}
        </button>
      </div>

      {confirmMaint && (
        <Confirm
          title={t.admin.maintenanceConfirmTitle}
          text={t.admin.maintenanceConfirmText}
          confirmLabel={t.admin.maintenanceConfirm}
          danger
          onClose={() => setConfirmMaint(false)}
          onConfirm={() => save({ maintenance: true, maintenanceMessage: message })}
        />
      )}
    </div>
  );
}
