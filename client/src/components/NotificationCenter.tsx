import { hasAdminPermission } from '@timba/shared';
import { Bell, Coins, LifeBuoy, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { post } from '../lib/api';
import {
  closeNotifications,
  hideNotifyPopup,
  openNotifications,
  useNotifications,
  useNotifyUi,
} from '../lib/notifications';
import { useStore } from '../store';
import { t } from '../strings';
import { NotificationList } from './NotificationList';
import { TopupActions } from './PupsoBank';
import { Modal } from './ui';

const SHOW_MS = 7000;

/**
 * A new notification of the bank or the support while the app is open: a card at the top, like a message from
 * another chat. A tap opens the sheet with the lists, the cross closes the card; a payment check waits for the admin's
 * buttons and stays until they are pressed.
 */
export function NotificationPopup() {
  const { popup, seq } = useNotifyUi();
  const live = useNotifications((s) => (popup ? s.lists[popup.kind]?.find((x) => x.id === popup.id) : undefined)) ?? popup;
  const pending = !!live?.topup && live.topup.status === 'pending';

  useEffect(() => {
    if (!popup || pending) return;
    const timer = setTimeout(hideNotifyPopup, SHOW_MS);
    return () => clearTimeout(timer);
  }, [popup, seq, pending]);

  if (!popup || !live) return null;
  const bank = live.kind === 'bank';
  return (
    <div className="pvp-popup msg-popup notify-popup" role="alert" onClick={() => openNotifications(live.kind)}>
      <div className={`notify-popup-icon ${live.kind}`}>{bank ? <Coins size={22} /> : <LifeBuoy size={22} />}</div>
      <div className="pvp-popup-body">
        <b>{bank ? t.notify.bankName : t.notify.supportName}</b>
        <small className="msg-popup-text">{live.text}</small>
        {live.topup && <TopupActions topup={live.topup} />}
      </div>
      <button
        className="icon-btn"
        onClick={(e) => {
          e.stopPropagation();
          hideNotifyPopup();
        }}
        aria-label={t.common.close}
      >
        <X size={18} />
      </button>
    </div>
  );
}

/** Both lists in a sheet over whatever is open: no trip through Settings, nothing to press «back» on. */
export function NotificationCenter() {
  const kind = useNotifyUi((s) => s.center);
  const isSupportOrBankAdmin = useStore(
    (s) => hasAdminPermission(s.me, 'support') || hasAdminPermission(s.me, 'bank'),
  );
  const unread = useNotifications((s) => s.unread);
  const supportList = useNotifications((s) => s.lists.support);
  const [tab, setTab] = useState<'bank' | 'support'>('bank');
  useEffect(() => {
    if (kind) setTab(kind);
  }, [kind]);
  if (!kind) return null;
  // the support's notifications are for support/bank admins; others see only the bank unless they received support notifications
  const showSupport = isSupportOrBankAdmin || !!supportList?.length || unread.support > 0;
  const readAll = () => {
    for (const k of ['bank', 'support'] as const) if (unread[k]) post(`/api/notifications/${k}/read`).catch(() => {});
  };
  return (
    <Modal
      title={t.notify.title}
      onClose={closeNotifications}
      className="notify-center"
      footer={
        unread.bank + unread.support > 0 ? (
          <button className="btn" onClick={readAll}>
            {t.notify.readAll}
          </button>
        ) : undefined
      }
    >
      {showSupport && (
        <div className="notify-tabs">
          <button className={tab === 'bank' ? 'on' : ''} onClick={() => setTab('bank')}>
            {t.notify.bankName}
            {unread.bank > 0 && <span className="badge">{unread.bank}</span>}
          </button>
          <button className={tab === 'support' ? 'on' : ''} onClick={() => setTab('support')}>
            {t.notify.supportName}
            {unread.support > 0 && <span className="badge">{unread.support}</span>}
          </button>
        </div>
      )}
      <NotificationList key={tab} kind={tab} />
    </Modal>
  );
}

/** The bell in the head of the chat list: shows up while something is unread. */
export function NotificationBell() {
  const n = useNotifications((s) => s.unread.bank + s.unread.support);
  const support = useNotifications((s) => s.unread.support);
  if (!n) return null;
  return (
    <button
      className="notify-bell"
      onClick={() => openNotifications(support && !useNotifications.getState().unread.bank ? 'support' : 'bank')}
      aria-label={t.notify.title}
      title={t.notify.title}
    >
      <Bell size={22} />
      <span className="badge">{n > 99 ? '99+' : n}</span>
    </button>
  );
}
