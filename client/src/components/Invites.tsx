import type { ChatDTO, InviteLinkDTO, JoinRequestDTO } from '@timba/shared';
import { Check, Copy, Link2, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { del, get, post } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { fetchChat, toast, toastError } from '../store';
import { t } from '../strings';
import { fullName } from '../lib/format';
import { Avatar, Confirm, Modal, Spinner, Toggle } from './ui';
import { UserName } from './UserName';

const inviteUrl = (token: string) => `${location.origin}/join/${token}`;
const dateTime = (ts: number) => new Date(ts).toLocaleString(t.locale, { dateStyle: 'short', timeStyle: 'short' });

/** Why a link does not work any more, or its deadline. */
function linkState(l: InviteLinkDTO): string {
  if (l.revoked) return t.invites.revoked;
  if (l.usageLimit !== null && l.uses >= l.usageLimit) return t.invites.usedUp;
  if (l.expiresAt !== null && l.expiresAt <= Date.now()) return t.invites.expired;
  return l.expiresAt ? t.invites.until(dateTime(l.expiresAt)) : t.invites.forever;
}

async function copyLink(token: string, done = t.invites.copied) {
  toast((await copyText(inviteUrl(token))) ? done : t.common.copyFailed);
}

/** Extra invite links: each with its name, deadline, limit of people and approval. */
export function InviteLinksModal({ chat, onClose }: { chat: ChatDTO; onClose: () => void }) {
  const [links, setLinks] = useState<InviteLinkDTO[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<InviteLinkDTO | null>(null);

  useEffect(() => {
    get<InviteLinkDTO[]>(`/api/chats/${chat.id}/invites`).then(setLinks).catch(toastError);
  }, [chat.id]);

  return (
    <Modal title={t.invites.manage} onClose={onClose} className="picker-modal invites-modal">
      {chat.inviteToken && (
        <div className="invite-main">
          <small className="muted-text">{t.invites.mainLink}</small>
          <button className="invite-main-link" onClick={() => void copyLink(chat.inviteToken!)}>
            <Link2 size={18} />
            <span className="break">{inviteUrl(chat.inviteToken)}</span>
            <Copy size={16} />
          </button>
        </div>
      )}
      <button className="info-row accent-row" onClick={() => setCreating(true)}>
        <Plus size={22} />
        <div>{t.invites.create}</div>
      </button>
      {!links && <Spinner />}
      {links && !links.length && <div className="list-hint">{t.invites.none}</div>}
      <div className="picker-list">
        {links?.map((l) => (
          <div key={l.token} className={`invite-item${l.active ? '' : ' inactive'}`}>
            <div className="invite-icon">
              <Link2 size={20} />
            </div>
            <div className="chat-item-body">
              <span className="chat-item-title">{l.title || inviteUrl(l.token).replace(/^https?:\/\//, '')}</span>
              <span className="chat-item-preview">
                {[
                  t.invites.uses(l.uses, l.usageLimit),
                  linkState(l),
                  l.approval ? t.invites.withApproval : '',
                  l.requests ? t.invites.requestsCount(l.requests) : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            {l.active && (
              <button className="icon-btn" aria-label={t.invites.copy} title={t.invites.copy} onClick={() => void copyLink(l.token)}>
                <Copy size={18} />
              </button>
            )}
            {l.revoked ? (
              <button
                className="icon-btn danger"
                aria-label={t.invites.remove}
                title={t.invites.remove}
                onClick={() => del<InviteLinkDTO[]>(`/api/chats/${chat.id}/invites/${l.token}`).then(setLinks).catch(toastError)}
              >
                <Trash2 size={18} />
              </button>
            ) : (
              <button className="icon-btn danger" aria-label={t.invites.revoke} title={t.invites.revoke} onClick={() => setRevoking(l)}>
                <X size={18} />
              </button>
            )}
          </div>
        ))}
      </div>
      {creating && (
        <CreateInviteModal
          chat={chat}
          onClose={() => setCreating(false)}
          onCreated={(l) => {
            setLinks((cur) => [l, ...(cur ?? [])]);
            void copyLink(l.token, t.invites.created);
          }}
        />
      )}
      {revoking && (
        <Confirm
          title={t.invites.revokeTitle}
          text={t.invites.revokeText}
          confirmLabel={t.invites.revoke}
          danger
          onClose={() => setRevoking(null)}
          onConfirm={() => post<InviteLinkDTO[]>(`/api/chats/${chat.id}/invites/${revoking.token}/revoke`).then(setLinks).catch(toastError)}
        />
      )}
    </Modal>
  );
}

const PERIODS: [keyof typeof t.invites.periods, number][] = [
  ['hour', 3600_000],
  ['day', 86400_000],
  ['week', 7 * 86400_000],
  ['month', 30 * 86400_000],
];
const LIMITS = [1, 10, 50, 100];

function CreateInviteModal({
  chat,
  onClose,
  onCreated,
}: {
  chat: ChatDTO;
  onClose: () => void;
  onCreated: (l: InviteLinkDTO) => void;
}) {
  const [title, setTitle] = useState('');
  const [period, setPeriod] = useState<number | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const [customLimit, setCustomLimit] = useState('');
  const [approval, setApproval] = useState(false);
  const [busy, setBusy] = useState(false);
  const custom = limit === -1;
  const limitValue = custom ? Math.floor(Number(customLimit)) || null : limit;

  async function create() {
    setBusy(true);
    try {
      const l = await post<InviteLinkDTO>(`/api/chats/${chat.id}/invites`, {
        title: title.trim(),
        expiresAt: period ? Date.now() + period : null,
        // with approval the admin decides anyway: no limit of people
        usageLimit: approval ? null : limitValue,
        approval,
      });
      onCreated(l);
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={t.invites.newTitle}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button className="btn text" disabled={busy || (custom && !limitValue && !approval)} onClick={create}>
            {t.invites.create}
          </button>
        </>
      }
    >
      <label className="field">
        <span>{t.invites.name}</span>
        <input value={title} maxLength={32} placeholder={t.invites.namePlaceholder} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="settings-caption">{t.invites.expires}</div>
      <div className="pill-row">
        <button type="button" className={`pill${period === null ? ' on' : ''}`} onClick={() => setPeriod(null)}>
          {t.invites.never}
        </button>
        {PERIODS.map(([k, ms]) => (
          <button key={k} type="button" className={`pill${period === ms ? ' on' : ''}`} onClick={() => setPeriod(ms)}>
            {t.invites.periods[k]}
          </button>
        ))}
      </div>
      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div>{t.invites.approval}</div>
            <small className="muted-text">{t.invites.approvalHint}</small>
          </div>
          <Toggle checked={approval} onChange={setApproval} />
        </div>
      </div>
      {!approval && (
        <>
          <div className="settings-caption">{t.invites.limit}</div>
          <div className="pill-row">
            <button type="button" className={`pill${limit === null ? ' on' : ''}`} onClick={() => setLimit(null)}>
              {t.invites.unlimited}
            </button>
            {LIMITS.map((n) => (
              <button key={n} type="button" className={`pill${limit === n ? ' on' : ''}`} onClick={() => setLimit(n)}>
                {n}
              </button>
            ))}
            <button type="button" className={`pill${custom ? ' on' : ''}`} onClick={() => setLimit(-1)}>
              {t.invites.customLimit}
            </button>
          </div>
          {custom && (
            <label className="field">
              <input
                type="number"
                min={1}
                max={99999}
                inputMode="numeric"
                autoFocus
                value={customLimit}
                onChange={(e) => setCustomLimit(e.target.value.replace(/\D/g, '').slice(0, 5))}
              />
            </label>
          )}
        </>
      )}
    </Modal>
  );
}

/** People who asked to join; admins with the "invite" right accept or decline them. */
export function RequestsModal({ chat, onClose }: { chat: ChatDTO; onClose: () => void }) {
  const [list, setList] = useState<JoinRequestDTO[] | null>(null);
  useEffect(() => {
    get<JoinRequestDTO[]>(`/api/chats/${chat.id}/requests`).then(setList).catch(toastError);
  }, [chat.id, chat.pendingRequests]);

  async function decide(userId: number, approve: boolean) {
    try {
      setList(await post<JoinRequestDTO[]>(`/api/chats/${chat.id}/requests/${userId}`, { approve }));
      toast(approve ? t.invites.approved : t.invites.declined);
      void fetchChat(chat.id);
    } catch (e) {
      toastError(e);
    }
  }

  return (
    <Modal title={t.invites.requests} onClose={onClose} className="picker-modal">
      {!list && <Spinner />}
      {list && !list.length && <div className="list-hint">{t.invites.noRequests}</div>}
      <div className="picker-list">
        {list?.map((r) => (
          <div key={r.user.id} className="chat-item compact request-item">
            <Avatar id={r.user.id} name={fullName(r.user)} fileId={r.user.avatarFileId} size={42} />
            <div className="chat-item-body">
              <span className="chat-item-title"><UserName user={r.user} /></span>
              <span className="chat-item-preview">
                {r.via ? t.invites.via(r.via) : t.invites.viaButton} · {dateTime(r.createdAt)}
              </span>
            </div>
            <button className="icon-btn" aria-label={t.invites.decline} title={t.invites.decline} onClick={() => void decide(r.user.id, false)}>
              <X size={20} />
            </button>
            <button className="btn small primary" onClick={() => void decide(r.user.id, true)}>
              <Check size={14} /> {t.invites.approve}
            </button>
          </div>
        ))}
      </div>
    </Modal>
  );
}
