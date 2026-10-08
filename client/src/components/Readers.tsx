import type { MessageDTO, ReaderDTO, ReactorDTO } from '@timba/shared';
import { useEffect, useState } from 'react';
import { get } from '../lib/api';
import { dayLabel, fullName, isSameDay, timeHM } from '../lib/format';
import { toastError } from '../store';
import { Avatar, Modal, Spinner } from './ui';
import { t } from '../strings';
import { UserName } from './UserName';

const readTime = (ts: number) =>
  isSameDay(ts, Date.now()) ? t.readers.at(timeHM(ts)) : t.readers.on(dayLabel(ts).toLowerCase(), timeHM(ts));

/** Who read my group message (and how they reacted); in a private chat (`single`) when the peer read it. */
export function ReadersModal({ msg, single, onClose }: { msg: MessageDTO; single?: boolean; onClose: () => void }) {
  const [readers, setReaders] = useState<ReaderDTO[] | null>(null);
  const [reactors, setReactors] = useState<ReactorDTO[]>([]);

  useEffect(() => {
    get<ReaderDTO[]>(`/api/messages/${msg.id}/readers`)
      .then(setReaders)
      .catch((e) => {
        toastError(e);
        onClose();
      });
    if (msg.reactions.length) get<ReactorDTO[]>(`/api/messages/${msg.id}/reactions`).then(setReactors).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msg.id]);

  // people who reacted count as readers too
  const list = readers
    ? [
        ...readers,
        ...reactors
          .filter((r) => !readers.some((x) => x.user.id === r.user.id))
          .map((r) => ({ user: r.user, readAt: 0 })),
      ]
    : null;

  return (
    <Modal title={single ? t.readers.privateTitle : list ? t.readers.title(list.length) : t.readers.loading} onClose={onClose} className="picker-modal">
      {!list && <Spinner />}
      {list && !list.length && <div className="list-hint">{t.readers.nobody}</div>}
      <div className="picker-list">
        {list?.map((r) => {
          const emoji = reactors.find((x) => x.user.id === r.user.id)?.emoji;
          return (
            <div key={r.user.id} className="chat-item compact">
              <Avatar id={r.user.id} name={fullName(r.user)} fileId={r.user.avatarFileId} size={36} />
              <div className="chat-item-body">
                <span className="chat-item-title"><UserName user={r.user} /></span>
                {r.readAt > 0 ? (
                  <span className="chat-item-preview">{readTime(r.readAt)}</span>
                ) : (
                  // the peer hides when they were last seen (or it was read before the times were kept)
                  single && <span className="chat-item-preview">{t.readers.noTime}</span>
                )}
              </div>
              {emoji && <span className="reaction-emoji big">{emoji}</span>}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
