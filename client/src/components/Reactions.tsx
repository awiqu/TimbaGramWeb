import type { MessageDTO, ReactionDTO, ReactorDTO } from '@timba/shared';
import { QUICK_REACTIONS, REACTIONS } from '@timba/shared';
import { ChevronDown } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { get } from '../lib/api';
import { fullName } from '../lib/format';
import { toastError } from '../store';
import { Avatar, Modal, Spinner, useLongPress } from './ui';
import { t } from '../strings';
import { UserName } from './UserName';

/** Row of reactions shown on top of the message menu; expands to the full palette. */
export function QuickReactions({ current, onPick }: { current?: string; onPick: (emoji: string) => void }) {
  const [all, setAll] = useState(false);
  const list = all ? REACTIONS : REACTIONS.slice(0, QUICK_REACTIONS);
  return (
    <div className={`quick-reactions${all ? ' all' : ''}`} onMouseDown={(e) => e.stopPropagation()}>
      {list.map((e) => (
        <button key={e} className={e === current ? 'on' : ''} onClick={() => onPick(e)} aria-label={e}>
          {e}
        </button>
      ))}
      {!all && (
        <button className="more" onClick={() => setAll(true)} aria-label={t.reactions.more}>
          <ChevronDown size={18} />
        </button>
      )}
    </div>
  );
}

function Chip({
  r,
  disabled,
  onToggle,
  onList,
}: {
  r: ReactionDTO;
  disabled?: boolean;
  onToggle: () => void;
  onList?: () => void;
}) {
  // show avatars instead of the number while only a few people reacted (like Telegram)
  const avatars = r.recent.length > 0 && r.count <= 3 && r.recent.length === r.count;
  // who reacted: a right click, or a long press on a phone (iPhone Safari has no context menu event);
  // the touches stay on the chip, so the message's own long press does not open its menu as well
  const press = useLongPress(() => onList?.());
  const touch = onList
    ? {
        onTouchStart: (e: React.TouchEvent) => {
          e.stopPropagation();
          press.onTouchStart(e);
        },
        onTouchMove: (e: React.TouchEvent) => {
          e.stopPropagation();
          press.onTouchMove(e);
        },
        onTouchEnd: (e: React.TouchEvent) => {
          e.stopPropagation();
          press.onTouchEnd(e);
        },
        onTouchCancel: press.onTouchCancel,
      }
    : {};
  return (
    <button
      className={`reaction-chip${r.mine ? ' mine' : ''}`}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onContextMenu={(e) => {
        if (!onList) return;
        e.stopPropagation();
        press.onContextMenu(e);
      }}
      {...touch}
    >
      <span className="reaction-emoji">{r.emoji}</span>
      {avatars ? (
        <span className="reaction-avatars">
          {r.recent.map((u) => (
            <Avatar key={u.id} id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={18} />
          ))}
        </span>
      ) : (
        <span className="reaction-count">{r.count}</span>
      )}
    </button>
  );
}

export const ReactionChips = memo(function ReactionChips({
  msg,
  canReact,
  onReact,
  onList,
}: {
  msg: MessageDTO;
  canReact: boolean;
  onReact: (m: MessageDTO, emoji: string) => void;
  onList?: (m: MessageDTO) => void;
}) {
  if (!msg.reactions.length) return null;
  return (
    <div className="reactions">
      {msg.reactions.map((r) => (
        <Chip
          key={r.emoji}
          r={r}
          disabled={!canReact}
          onToggle={() => onReact(msg, r.emoji)}
          onList={onList && r.recent.length ? () => onList(msg) : undefined}
        />
      ))}
    </div>
  );
});

/** Who reacted, with a tab per emoji. */
export function ReactorsModal({ msg, onClose }: { msg: MessageDTO; onClose: () => void }) {
  const [list, setList] = useState<ReactorDTO[] | null>(null);
  const [tab, setTab] = useState<string | null>(null);
  useEffect(() => {
    get<ReactorDTO[]>(`/api/messages/${msg.id}/reactions`)
      .then(setList)
      .catch((e) => {
        toastError(e);
        onClose();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msg.id]);
  const shown = list?.filter((r) => !tab || r.emoji === tab);
  return (
    <Modal title={t.reactions.title} onClose={onClose} className="picker-modal">
      <div className="tabs reaction-tabs">
        <button className={!tab ? 'on' : ''} onClick={() => setTab(null)}>
          {t.reactions.all(list?.length ?? 0)}
        </button>
        {msg.reactions.map((r) => (
          <button key={r.emoji} className={tab === r.emoji ? 'on' : ''} onClick={() => setTab(r.emoji)}>
            {r.emoji} {r.count}
          </button>
        ))}
      </div>
      {!list && <Spinner />}
      <div className="picker-list">
        {shown?.map((r) => (
          <div key={r.user.id} className="chat-item compact">
            <Avatar id={r.user.id} name={fullName(r.user)} fileId={r.user.avatarFileId} size={36} />
            <div className="chat-item-body">
              <span className="chat-item-title"><UserName user={r.user} /></span>
            </div>
            <span className="reaction-emoji big">{r.emoji}</span>
          </div>
        ))}
      </div>
    </Modal>
  );
}
