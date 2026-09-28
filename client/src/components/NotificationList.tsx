import type { NotificationDTO, NotificationKind } from '@timba/shared';
import { BellOff } from 'lucide-react';
import { useEffect } from 'react';
import { get, post } from '../lib/api';
import { chatListTime } from '../lib/format';
import { useNotifications } from '../lib/notifications';
import { toastError } from '../store';
import { t } from '../strings';
import { TopupActions } from './PupsoBank';
import { Spinner } from './ui';

/** ТимбаКоины → Уведомления and Поддержка → Уведомления (the admin): the newest first, seen on open. */
export function NotificationList({ kind }: { kind: NotificationKind }) {
  const list = useNotifications((s) => s.lists[kind]);
  const unread = useNotifications((s) => s.unread[kind]);

  useEffect(() => {
    get<NotificationDTO[]>(`/api/notifications/${kind}`)
      .then((items) => useNotifications.setState((s) => ({ lists: { ...s.lists, [kind]: items } })))
      .catch(toastError);
  }, [kind]);

  // whatever arrives while the list is open is seen too
  useEffect(() => {
    if (unread) post(`/api/notifications/${kind}/read`).catch(() => {});
  }, [kind, unread]);

  if (!list) return <Spinner />;
  if (!list.length) {
    return (
      <div className="notify-empty muted-text">
        <BellOff size={36} />
        {t.notify.empty}
      </div>
    );
  }
  return (
    <div className="notify-list">
      {list.map((n) => (
        <div key={n.id} className={`notify-item${n.read ? '' : ' unread'}`}>
          <div className="notify-text pre-wrap">{n.text}</div>
          {n.topup && <TopupActions topup={n.topup} />}
          <small className="muted-text">{chatListTime(n.createdAt)}</small>
        </div>
      ))}
    </div>
  );
}
