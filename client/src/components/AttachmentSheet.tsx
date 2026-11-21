import type { ChatDTO } from '@timba/shared';
import { BarChart3, Check, Coins, FileText, Gift, Image, ListChecks, PiggyBank } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ChatGiftShop } from './gifts/Gifts';
import { PollCreateModal } from './Poll';
import { Modal } from './ui';
import { t } from '../strings';
import './attachmentSheet.css';

type AttachmentTab = 'gallery' | 'gift' | 'file' | 'poll' | 'checklist' | 'coins';

export function AttachmentSheet({ chat, close, media, gift, poll, checklist, coins, fund, room,
  attachMedia, openFiles, openChecklist, openCoins, openFund, replyToId, onPollCreated }: {
  chat: ChatDTO;
  close: () => void;
  media: boolean;
  gift: boolean;
  poll: boolean;
  checklist: boolean;
  coins: boolean;
  fund: boolean;
  room: number;
  attachMedia: (files: File[]) => void;
  openFiles: () => void;
  openChecklist: () => void;
  openCoins: () => void;
  openFund: () => void;
  replyToId: number | null;
  onPollCreated: () => void;
}) {
  const tabs: { id: AttachmentTab; label: string; icon: typeof FileText; allowed: boolean }[] = [
    { id: 'gallery', label: t.composer.gallery, icon: Image, allowed: media },
    { id: 'gift', label: t.gifts.attachment, icon: Gift, allowed: gift },
    { id: 'file', label: t.composer.file, icon: FileText, allowed: media },
    { id: 'poll', label: t.composer.poll, icon: BarChart3, allowed: poll },
    { id: 'checklist', label: t.cards.checklist, icon: ListChecks, allowed: checklist },
    { id: 'coins', label: t.composer.attachmentCoins, icon: Coins, allowed: coins || fund },
  ];
  const [selected, setSelected] = useState(tabs.find(tab => tab.allowed)?.id);
  const active = tabs.find(tab => tab.id === selected && tab.allowed) ?? tabs.find(tab => tab.allowed);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.closest('.modal-body')?.scrollTo({ top: 0 });
  }, [active?.id]);
  if (!active) return null;

  function launch(action: () => void) {
    action();
    close();
  }

  return <Modal className="attachment-sheet" title={active.id === 'poll' ? t.poll.createTitle : active.label} onClose={close}
    footer={<nav className="attachment-tabs" aria-label={t.composer.attach}>
      {tabs.filter(tab => tab.allowed).map(({ id, icon: Icon, label }) =>
        <button key={id} type="button" aria-pressed={active.id === id} onClick={() => setSelected(id)}>
          <Icon size={22} aria-hidden="true" /><span>{label}</span>
        </button>)}
    </nav>}>
    <div ref={panel}>
      {media && <div hidden={active.id !== 'gallery'}>
        <AttachmentGallery room={room} attach={files => launch(() => attachMedia(files))} />
      </div>}
      {active.id === 'gift' && <ChatGiftShop chat={chat} close={close} />}
      {active.id === 'file' && <div className="attachment-actions">
        <button className="btn" onClick={() => launch(openFiles)}><FileText size={20} />{t.composer.file}</button>
      </div>}
      {poll && <div hidden={active.id !== 'poll'}>
        <PollCreateModal inline chat={chat} replyToId={replyToId} onClose={close} onCreated={onPollCreated} />
      </div>}
      {active.id === 'checklist' && <div className="attachment-actions">
        <button className="btn" onClick={() => launch(openChecklist)}><ListChecks size={20} />{t.cards.checklist}</button>
      </div>}
      {active.id === 'coins' && <div className="attachment-actions">
        {coins && <button className="btn" onClick={() => launch(openCoins)}><Coins size={20} />{t.cards.coins}</button>}
        {fund && <button className="btn" onClick={() => launch(openFund)}><PiggyBank size={20} />{t.cards.fund}</button>}
      </div>}
    </div>
  </Modal>;
}

function AttachmentGallery({ room, attach }: { room: number; attach: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const previews = useRef<{ file: File; url: string }[]>([]);
  const [items, setItems] = useState(previews.current);
  const [picked, setPicked] = useState<number[]>([]);
  useEffect(() => () => {
    for (const item of previews.current) URL.revokeObjectURL(item.url);
  }, []);

  function pick(files: File[]) {
    for (const item of previews.current) URL.revokeObjectURL(item.url);
    previews.current = files.map(file => ({ file, url: URL.createObjectURL(file) }));
    setItems(previews.current);
    setPicked(files.map((_, i) => i).slice(0, room));
  }

  return <div className="attachment-gallery">
    <input ref={input} hidden type="file" accept="image/*,video/*" multiple onChange={e => {
      const files = Array.from(e.currentTarget.files ?? []);
      e.currentTarget.value = '';
      if (files.length) pick(files);
    }} />
    <div className="attachment-gallery-actions">
      <button className="btn" type="button" disabled={room === 0} onClick={() => input.current?.click()}>
        <Image size={19} />{t.composer.chooseMedia}
      </button>
      {!!picked.length && <button className="btn primary" type="button" disabled={picked.length > room}
        onClick={() => attach(picked.map(i => items[i]!.file))}>{t.composer.attachSelected(picked.length)}</button>}
    </div>
    {!!items.length && <div className="attachment-previews">
      {items.map(({ file, url }, i) => {
        const active = picked.includes(i);
        return <button type="button" key={url} aria-label={file.name} title={file.name} aria-pressed={active}
          disabled={!active && picked.length >= room}
          onClick={() => setPicked(list => list.includes(i) ? list.filter(index => index !== i) : [...list, i])}>
          {file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|3gp)$/i.test(file.name)
            ? <video src={url} muted playsInline preload="metadata" />
            : <img src={url} alt="" loading="lazy" />}
          <span>{active && <Check size={14} />}</span>
        </button>;
      })}
    </div>}
  </div>;
}
