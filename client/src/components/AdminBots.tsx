import type { AdminBotDTO, BotSettingsDTO } from '@timba/shared';
import { Settings2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, put } from '../lib/api';
import { fullName, viewerDate } from '../lib/format';
import { toast, toastError, ui } from '../store';
import { t } from '../strings';
import { Avatar, Spinner, Toggle } from './ui';
import { BotManageModal } from './BotManager';
import { UserName } from './UserName';

const digits = (v: string) => v.replace(/\D/g, '').slice(0, 9);

/** What applies to every bot: creating them, their payments, the share the cash takes. */
function SettingsCard() {
  const [s, setS] = useState<BotSettingsDTO | null>(null);
  const [v, setV] = useState({ maxPerUser: '', feePercent: '', maxInvoice: '', invoiceTtlHours: '' });
  const load = () =>
    get<BotSettingsDTO>('/api/admin/bots/settings')
      .then((r) => {
        setS(r);
        setV({ maxPerUser: String(r.maxPerUser), feePercent: String(r.feePercent), maxInvoice: String(r.maxInvoice), invoiceTtlHours: String(r.invoiceTtlHours) });
      })
      .catch(toastError);
  useEffect(() => {
    void load();
  }, []);
  if (!s) return <Spinner />;
  const save = async (patchBody: Partial<BotSettingsDTO>) => {
    try {
      const r = await put<BotSettingsDTO>('/api/admin/bots/settings', patchBody);
      setS(r);
      toast(t.common.saved);
    } catch (e) {
      toastError(e);
    }
  };
  const changed =
    Number(v.maxPerUser) !== s.maxPerUser ||
    Number(v.feePercent) !== s.feePercent ||
    Number(v.maxInvoice) !== s.maxInvoice ||
    Number(v.invoiceTtlHours) !== s.invoiceTtlHours;
  const fields: [keyof typeof v, string, string?][] = [
    ['maxPerUser', t.bots.settingsMax],
    ['feePercent', t.bots.settingsFee, t.bots.settingsFeeHint],
    ['maxInvoice', t.bots.settingsMaxInvoice],
    ['invoiceTtlHours', t.bots.settingsTtl],
  ];
  return (
    <div className="admin-card">
      <div className="settings-caption">{t.bots.settingsTitle}</div>
      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div>
              <b>{t.bots.settingsCreate}</b>
            </div>
            <small className="muted-text">{t.bots.settingsCreateHint}</small>
          </div>
          <Toggle checked={s.createEnabled} onChange={(on) => void save({ createEnabled: on })} />
        </div>
        <div className="settings-row">
          <div>
            <div>
              <b>{t.bots.settingsPayments}</b>
            </div>
            <small className="muted-text">{t.bots.settingsPaymentsHint}</small>
          </div>
          <Toggle checked={s.paymentsEnabled} onChange={(on) => void save({ paymentsEnabled: on })} />
        </div>
      </div>
      <div className="bank-settings">
        {fields.map(([key, label, hint]) => (
          <label key={key} className="field">
            <span>{label}</span>
            <input inputMode="numeric" value={v[key]} onChange={(e) => setV({ ...v, [key]: digits(e.target.value) })} />
            {hint && <small className="muted-text">{hint}</small>}
          </label>
        ))}
      </div>
      <button
        className="btn"
        disabled={!changed}
        onClick={() =>
          void save({
            maxPerUser: Number(v.maxPerUser),
            feePercent: Number(v.feePercent),
            maxInvoice: Number(v.maxInvoice),
            invoiceTtlHours: Number(v.invoiceTtlHours),
          }).then(load)
        }
      >
        {t.common.save}
      </button>
    </div>
  );
}

/** Admin panel → «Боты»: every bot with its owner; the ones people made can be deleted or lose their token. */
export default function AdminBots() {
  const navigate = useNavigate();
  const [bots, setBots] = useState<AdminBotDTO[] | null>(null);
  const [manage, setManage] = useState<number | null>(null);
  const openChat = (username: string) => {
    ui.setAdminOpen(false);
    ui.setSidebar('chats');
    navigate(`/u/${username}`);
  };

  const load = () => get<AdminBotDTO[]>('/api/admin/bots').then(setBots).catch(toastError);
  useEffect(() => {
    void load();
  }, []);

  if (!bots) return <Spinner />;
  return (
    <div className="admin-bots">
      <SettingsCard />
      <p className="muted-text">{t.bots.adminHint}</p>
      {bots.length === 0 && <div className="muted-text">{t.bots.adminEmpty}</div>}
      {bots.map((b, i) => (
        <div key={b.user.id} className="admin-card admin-bot bm-rise" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
          <Avatar id={b.user.id} name={fullName(b.user)} fileId={b.user.avatarFileId} size={48} onClick={() => openChat(b.user.username)} />
          <div className="admin-bot-main">
            <button className="admin-bot-name" onClick={() => openChat(b.user.username)} title={t.bots.mgr.openChat}>
              <UserName user={b.user} botTag={false} />
            </button>
            <div className="muted-text small">
              @{b.user.username} · {viewerDate(b.createdAt)}
            </div>
            <div className="muted-text small">
              {b.builtin ? t.bots.adminBuiltin : t.bots.adminOwner(b.owner ? `@${b.owner.username}` : '—')}
              {' · '}
              {t.bots.adminCommands(b.commands)}
              {b.webhook ? ` · ${t.bots.adminWebhook}` : ''}
              {b.pending ? ` · ${t.bots.adminPending(b.pending)}` : ''}
              {b.disabled ? ` · ${t.bots.adminFrozen}` : ''}
            </div>
            {(!b.builtin || b.paidInvoices > 0) && (
              <div className="muted-text small">
                {!b.builtin && `${t.bots.adminWallet(b.wallet, b.ownBalance === -1 ? '∞' : b.ownBalance)} · `}
                {t.bots.adminEarned(b.paidInvoices, b.earned)}
              </div>
            )}
          </div>
          {!b.builtin && (
            <button className="btn small" onClick={() => setManage(b.user.id)}>
              <Settings2 size={16} /> {t.bots.mgr.manage}
            </button>
          )}
        </div>
      ))}
      {manage !== null && (
        <BotManageModal
          id={manage}
          onClose={() => {
            setManage(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
