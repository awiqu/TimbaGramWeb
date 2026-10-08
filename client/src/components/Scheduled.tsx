import type { ScheduledMessageDTO } from '@timba/shared';
import { BellOff, Clock, Send, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { del, get, patch, post } from '../lib/api';
import { dayLabel, messagePreview, timeHM } from '../lib/format';
import { addMessage, toastError } from '../store';
import { RichText } from './MessageBubble';
import { Modal, Spinner } from './ui';
import { t } from '../strings';

/** yyyy-mm-ddThh:mm in local time, for <input type="datetime-local"> */
function localInput(ts: number) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function at(hours: number, minutes: number, dayOffset: number) {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hours, minutes, 0, 0);
  return d.getTime();
}

/** "Отправить позже": pick the time. */
export function ScheduleModal({
  onClose,
  onPick,
  title = t.schedule.title,
  confirmLabel = t.schedule.confirm,
  initial,
}: {
  onClose: () => void;
  onPick: (sendAt: number) => void;
  title?: string;
  confirmLabel?: string;
  /** the time already chosen, when it is being changed */
  initial?: number;
}) {
  const [value, setValue] = useState(() => localInput(initial ?? Date.now() + 3600_000));
  const presets: [string, number][] = [
    [t.schedule.inHour, Date.now() + 3600_000],
    ...(at(21, 0, 0) > Date.now() + 60_000 ? [[t.schedule.tonight, at(21, 0, 0)] as [string, number]] : []),
    [t.schedule.tomorrow, at(9, 0, 1)],
  ];
  const ts = new Date(value).getTime();
  const valid = Number.isFinite(ts) && ts > Date.now() + 10_000;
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
            className="btn text"
            disabled={!valid}
            onClick={() => {
              onClose();
              onPick(ts);
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="pill-row">
        {presets.map(([label, time]) => (
          <button key={label} className="pill" onClick={() => setValue(localInput(time))}>
            {label}
          </button>
        ))}
      </div>
      <label className="field">
        <span>{t.schedule.when}</span>
        <input type="datetime-local" value={value} min={localInput(Date.now())} onChange={(e) => setValue(e.target.value)} />
      </label>
    </Modal>
  );
}

/** Messages waiting to be sent in this chat: send now, move to another time or delete. */
export function ScheduledListModal({ chatId, onClose }: { chatId: number; onClose: () => void }) {
  const [list, setList] = useState<ScheduledMessageDTO[] | null>(null);
  const [moving, setMoving] = useState<ScheduledMessageDTO | null>(null);
  const load = () =>
    get<ScheduledMessageDTO[]>(`/api/chats/${chatId}/scheduled`)
      .then((l) => {
        setList(l);
        if (!l.length) onClose();
      })
      .catch(toastError);
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId]);

  return (
    <Modal title={t.schedule.listTitle} onClose={onClose} className="scheduled-modal">
      {!list ? (
        <Spinner />
      ) : (
        <div className="scheduled-list">
          {list.map((s) => (
            <div key={s.id} className="scheduled-item">
              <div className="scheduled-body">
                <small className="muted-text">
                  {dayLabel(s.sendAt)}, {timeHM(s.sendAt)} {s.silent && <BellOff size={12} />}
                </small>
                <div className="scheduled-text">
                  {s.text ? (
                    <RichText text={s.text} />
                  ) : (
                    messagePreview({ attachments: s.attachments, text: '', kind: 'media', poll: null } as never)
                  )}
                  {s.text && s.attachments.length > 0 && <small className="muted-text"> · 📎 {s.attachments.length}</small>}
                </div>
              </div>
              <button
                className="icon-btn accent"
                title={t.schedule.sendNow}
                onClick={async () => {
                  try {
                    addMessage(await post(`/api/scheduled/${s.id}/send`), { fromSelf: true });
                    void load();
                  } catch (e) {
                    toastError(e);
                  }
                }}
              >
                <Send size={18} />
              </button>
              <button className="icon-btn" title={t.schedule.reschedule} onClick={() => setMoving(s)}>
                <Clock size={18} />
              </button>
              <button
                className="icon-btn danger"
                title={t.common.delete}
                onClick={async () => {
                  try {
                    await del(`/api/scheduled/${s.id}`);
                    void load();
                  } catch (e) {
                    toastError(e);
                  }
                }}
              >
                <Trash2 size={18} />
              </button>
            </div>
          ))}
        </div>
      )}
      {moving && (
        <ScheduleModal
          title={t.schedule.reschedule}
          confirmLabel={t.schedule.save}
          initial={moving.sendAt}
          onClose={() => setMoving(null)}
          onPick={(sendAt) => patch(`/api/scheduled/${moving.id}`, { sendAt }).then(load, toastError)}
        />
      )}
    </Modal>
  );
}
