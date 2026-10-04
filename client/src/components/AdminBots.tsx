import type { AdminBotDTO } from '@timba/shared';
import { KeyRound, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { del, get, post } from '../lib/api';
import { fullName, viewerDate } from '../lib/format';
import { toast, toastError, ui } from '../store';
import { t } from '../strings';
import { Avatar, Confirm, Spinner } from './ui';
import { UserName } from './UserName';

/** Admin panel → «Боты»: every bot with its owner; the ones people made can be deleted or lose their token. */
export default function AdminBots() {
  const [bots, setBots] = useState<AdminBotDTO[] | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'delete' | 'revoke'; bot: AdminBotDTO } | null>(null);

  const load = () => get<AdminBotDTO[]>('/api/admin/bots').then(setBots).catch(toastError);
  useEffect(() => {
    void load();
  }, []);

  if (!bots) return <Spinner />;
  return (
    <div className="admin-bots">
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
            </div>
          </div>
          {!b.builtin && (
            <div className="admin-bot-actions">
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
