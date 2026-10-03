import { BellOff } from 'lucide-react';
import { setNotifications } from '../store';
import { t } from '../strings';
import { ContextMenu } from './ui';

const HOUR = 3600;

/** "Turn notifications off": for an hour, 8 hours, 2 days or for good — like in Telegram. */
export function MuteMenu({ chatId, x, y, onClose }: { chatId: number; x: number; y: number; onClose: () => void }) {
  const options: [string, number | undefined][] = [
    [t.sidebar.muteFor.hour, HOUR],
    [t.sidebar.muteFor.hours8, 8 * HOUR],
    [t.sidebar.muteFor.days2, 48 * HOUR],
    [t.sidebar.muteFor.forever, undefined],
  ];
  return (
    <ContextMenu
      x={x}
      y={y}
      onClose={onClose}
      items={options.map(([label, seconds]) => ({
        label,
        icon: <BellOff size={18} />,
        onClick: () => void setNotifications(chatId, true, seconds),
      }))}
    />
  );
}
