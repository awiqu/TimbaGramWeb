import type { AccountDTO } from '@timba/shared';
import { Check, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { get } from '../lib/api';
import { fullName } from '../lib/format';
import { addAccount, loadAccounts, switchAccount, useStore } from '../store';
import { t } from '../strings';
import { PremiumBadge } from './Premium';
import { Avatar, ContextMenu, type MenuItem } from './ui';

const badge = (n: number) => (n > 99 ? '99+' : String(n));

/** Unread messages of the accounts that are not open: they count on the "Настройки" tab, as in Telegram. */
export const useOtherAccountsUnread = () =>
  useStore((s) => s.accounts.reduce((sum, a) => sum + (a.current ? 0 : a.unread), 0));

/** The accounts group in Settings: switch to another account or add one. */
export function AccountsGroup() {
  const accounts = useStore((s) => s.accounts);
  const impersonating = useStore((s) => !!s.me?.impersonator);
  useEffect(() => void loadAccounts(), []);
  if (impersonating) return null;
  const others = accounts.filter((a) => !a.current);
  return (
    <div className="ios-group">
      {others.map((a) => (
        <button key={a.id} className="ios-row account-row" onClick={() => void switchAccount(a.id)}>
          <Avatar id={a.id} name={fullName(a)} fileId={a.avatarFileId} size={30} />
          <span className="ios-label">
            {fullName(a)}
            <PremiumBadge user={a} size={16} />
          </span>
          {a.unread > 0 && <span className="badge">{badge(a.unread)}</span>}
        </button>
      ))}
      <button className="ios-row account-row add" onClick={() => void addAccount()}>
        <span className="account-add-icon">
          <Plus size={20} />
        </span>
        <span className="ios-label">{t.accounts.add}</span>
      </button>
    </div>
  );
}

/** Long press on the "Настройки" tab: the quick account switcher. */
export function AccountsMenu({ x, y, onClose }: { x: number; y: number; onClose: () => void }) {
  const accounts = useStore((s) => s.accounts);
  useEffect(() => void loadAccounts(), []);
  const items: MenuItem[] = accounts.map((a) => ({
    label: a.unread > 0 ? `${fullName(a)} (${badge(a.unread)})` : fullName(a),
    icon: a.current ? <Check size={20} /> : <Avatar id={a.id} name={fullName(a)} fileId={a.avatarFileId} size={22} />,
    onClick: () => void (a.current ? undefined : switchAccount(a.id)),
  }));
  items.push({ label: t.accounts.add, icon: <Plus size={20} />, onClick: () => void addAccount() });
  return <ContextMenu x={x} y={y} items={items} onClose={onClose} />;
}

/** On the login page after "Добавить аккаунт": the accounts already here, to go back to one of them. */
export function AuthAccounts() {
  const [accounts, setAccounts] = useState<AccountDTO[]>([]);
  useEffect(() => {
    get<AccountDTO[]>('/api/auth/accounts')
      .then(setAccounts)
      .catch(() => {});
  }, []);
  if (!accounts.length) return null;
  return (
    <div className="auth-accounts">
      <div className="muted-text center">{t.accounts.addHint}</div>
      <div className="auth-accounts-caption">{t.accounts.yours}</div>
      {accounts.map((a) => (
        <button key={a.id} type="button" className="auth-account" onClick={() => void switchAccount(a.id)}>
          <Avatar id={a.id} name={fullName(a)} fileId={a.avatarFileId} size={36} />
          <span className="auth-account-name">
            <b>{fullName(a)}</b>
            <span className="muted-text">@{a.username}</span>
          </span>
          {a.unread > 0 && <span className="badge">{badge(a.unread)}</span>}
        </button>
      ))}
    </div>
  );
}
