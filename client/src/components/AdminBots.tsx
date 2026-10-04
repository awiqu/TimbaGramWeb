import type { AdminBotDTO, BotSettingsDTO } from '@timba/shared';
import { Ban, KeyRound, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { del, get, patch, post, put } from '../lib/api';
import { fullName, viewerDate } from '../lib/format';
import { toast, toastError, ui } from '../store';
import { t } from '../strings';
import { Avatar, Confirm, Spinner, Toggle } from './ui';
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
  const [bots, setBots] = useState<AdminBotDTO[] | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'delete' | 'revoke'; bot: AdminBotDTO } | null>(null);

  const load = () => get<AdminBotDTO[]>('/api/admin/bots').then(setBots).catch(toastError);
  useEffect(() => {
    void load();
  }, []);

  async function changeBot(b: AdminBotDTO, body: { disabled?: boolean; paymentsEnabled?: boolean }) {
    try {
      const r = await patch<AdminBotDTO>(`/api/admin/bots/${b.user.id}`, body);
      setBots((list) => list?.map((x) => (x.user.id === r.user.id ? r : x)) ?? null);
    } catch (e) {
      toastError(e);
    }
  }

  if (!bots) return <Spinner />;
  return (
    <div className="admin-bots">
      <SettingsCard />
      <p className="muted-text">{t.bots.adminHint}</p>
      {bots.length === 0 && <div className="muted-text">{t.bots.adminEmpty}</div>}
      {bots.map((b) => (
        <div key={b.user.id} className="admin-card admin-bot">
          <Avatar id={b.user.id} name={fullName(b.user)} fileId={b.user.avatarFileId} size={44} />
          <div className="admin-bot-main">
            <b>
              <UserName user={b.user} botTag={false} />
            </b>
            <div className="muted-text small">
              @{b.user.username} · {viewerDate(b.createdAt)}
            </div>
            <div className="muted-text small">
              {b.builtin ? (
                t.bots.adminBuiltin
              ) : b.owner ? (
                <button className="link-btn" onClick={() => ui.openAdmin({ tab: 'users' })}>
                  {t.bots.adminOwner(`@${b.owner.username}`)}
                </button>
              ) : (
                t.bots.adminOwner('—')
              )}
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
            <div className="admin-bot-actions">
              <label className="admin-bot-toggle" title={t.bots.adminPayments}>
                <small>{t.bots.adminPayments}</small>
                <Toggle checked={b.paymentsEnabled} onChange={(on) => void changeBot(b, { paymentsEnabled: on })} />
              </label>
              <button
                className={`icon-btn${b.disabled ? ' danger' : ''}`}
                title={b.disabled ? t.bots.adminUnfreeze : `${t.bots.adminFreeze}. ${t.bots.adminFreezeHint}`}
                onClick={() => void changeBot(b, { disabled: !b.disabled })}
              >
                <Ban size={20} />
              </button>
              <button className="icon-btn" title={t.bots.adminRevoke} onClick={() => setConfirm({ kind: 'revoke', bot: b })}>
                <KeyRound size={20} />
              </button>
              <button className="icon-btn danger" title={t.bots.adminDelete} onClick={() => setConfirm({ kind: 'delete', bot: b })}>
                <Trash2 size={20} />
              </button>
            </div>
          )}
        </div>
      ))}
      {confirm && (
        <Confirm
          title={confirm.kind === 'delete' ? t.bots.adminDeleteTitle(`@${confirm.bot.user.username}`) : t.bots.adminRevoke}
          text={confirm.kind === 'delete' ? t.bots.adminDeleteText : undefined}
          confirmLabel={confirm.kind === 'delete' ? t.bots.adminDelete : t.bots.adminRevoke}
          danger
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            try {
              if (confirm.kind === 'delete') {
                await del(`/api/admin/bots/${confirm.bot.user.id}`);
                toast(t.bots.adminDeleted);
              } else {
                await post(`/api/admin/bots/${confirm.bot.user.id}/revoke`);
                toast(t.bots.adminRevoked);
              }
              void load();
            } catch (e) {
              toastError(e);
            }
          }}
        />
      )}
    </div>
  );
}
