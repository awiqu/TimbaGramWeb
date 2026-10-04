import type { ChatDTO, InlineButtonDTO, InvoiceDTO, InvoicePayResult, MessageDTO, UserDTO } from '@timba/shared';
import { Coins, Copy, ExternalLink, Menu, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type MenuCommand, commandText, pressButton, useBotInfo, useButtonPending } from '../lib/bots';
import { fullName } from '../lib/format';
import { get, post } from '../lib/api';
import { fetchChat, loadBank, setBankBalance, toast, toastError, useStore } from '../store';
import { t } from '../strings';
import { Avatar, Modal, Spinner } from './ui';

/** The buttons a bot puts under its message (InlineKeyboardMarkup); they follow the width of the bubble. */
export function InlineKeyboard({ msg, disabled }: { msg: MessageDTO; disabled?: boolean }) {
  const kb = msg.replyMarkup;
  if (!kb?.rows.length) return null;
  return (
    <div className="inline-kb" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {kb.rows.map((row, i) => (
        <div className="inline-kb-row" key={i}>
          {row.map((b, j) => (
            <InlineButton key={j} msg={msg} b={b} disabled={disabled} />
          ))}
        </div>
      ))}
    </div>
  );
}

function InlineButton({ msg, b, disabled }: { msg: MessageDTO; b: InlineButtonDTO; disabled?: boolean }) {
  const pending = useButtonPending(msg.id, b.callbackData);
  return (
    <button className={`inline-kb-btn${pending ? ' pending' : ''}`} disabled={disabled || msg.id < 0} onClick={() => void pressButton(msg, b)}>
      {pending ? (
        <Spinner size={16} />
      ) : (
        <>
          <span>{b.text}</span>
          {b.invoiceId ? <Coins size={14} className="inline-kb-icon" /> : b.url ? <ExternalLink size={12} className="inline-kb-icon" /> : b.copyText !== undefined ? <Copy size={12} className="inline-kb-icon" /> : null}
        </>
      )}
    </button>
  );
}

/** The keyboard a bot showed under the input field: a press sends the button's text as a message. */
export function ReplyKeyboard({ chat, onPress }: { chat: ChatDTO; onPress: (text: string) => void }) {
  const kb = chat.keyboard;
  if (!kb || kb.type !== 'keyboard') return null;
  return (
    <div className={`reply-kb${kb.resize ? ' small' : ''}`}>
      {kb.rows.map((row, i) => (
        <div className="reply-kb-row" key={i}>
          {row.map((text, j) => (
            <button key={j} className="reply-kb-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => onPress(text)}>
              {text}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

/** «Меню» left of the input field: the commands of the bot (of every bot of a group). */
export function BotMenuButton({ commands, open, onToggle }: { commands: MenuCommand[]; open: boolean; onToggle: () => void }) {
  if (!commands.length) return null;
  return (
    <button className={`bot-menu-btn${open ? ' open' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={onToggle} aria-label={t.bots.menu} title={t.bots.menuTitle}>
      <Menu size={20} />
      <span>{t.bots.menu}</span>
    </button>
  );
}

/** The list of commands: a tap sends the command at once. */
export function BotCommandList({
  commands,
  showBot,
  onPick,
  active,
}: {
  commands: MenuCommand[];
  /** write «/start@bot»: several bots in one group may have the same command */
  showBot: boolean;
  onPick: (c: MenuCommand) => void;
  /** the highlighted row of the «/» suggestions */
  active?: number;
}) {
  if (!commands.length) return <div className="bot-commands empty">{t.bots.menuEmpty}</div>;
  return (
    <div className="bot-commands">
      {commands.map((c, i) => (
        <button
          key={`${c.botId}:${c.command}`}
          className={`bot-command${active === i ? ' hover' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(c)}
        >
          <b>{commandText(c, showBot)}</b>
          <span>{c.description}</span>
        </button>
      ))}
    </div>
  );
}

/** What an empty chat with a bot shows: «Что умеет этот бот?» and the description. */
export function BotIntro({ bot }: { bot: UserDTO }) {
  const info = useBotInfo(bot.id, true);
  return (
    <div className="bot-intro">
      <Avatar id={bot.id} name={fullName(bot)} fileId={bot.avatarFileId} size={72} />
      <b>{t.bots.whatCanDo}</b>
      <p>{info ? info.description || bot.bio || t.bots.startHint : ' '}</p>
    </div>
  );
}

/** The bot answered a button with an alert. */
export function BotAlertHost() {
  const text = useStore((s) => s.botAlert);
  if (!text) return null;
  return (
    <Modal
      onClose={() => useStore.setState({ botAlert: null })}
      footer={
        <button className="btn text" onClick={() => useStore.setState({ botAlert: null })}>
          {t.bots.alertOk}
        </button>
      }
    >
      <p className="bot-alert-text">{text}</p>
    </Modal>
  );
}

/** The window of a bot's invoice: who asks, for what, how much, and «Оплатить». Opens from the button under the message. */
export function PayInvoiceHost() {
  const id = useStore((s) => s.payInvoiceId);
  if (!id) return null;
  return <PayInvoiceModal id={id} onClose={() => useStore.setState({ payInvoiceId: null })} />;
}

function PayInvoiceModal({ id, onClose }: { id: number; onClose: () => void }) {
  const [inv, setInv] = useState<InvoiceDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const balance = useStore((s) => s.bank?.balance);
  useEffect(() => {
    void loadBank();
    get<InvoiceDTO>(`/api/invoices/${id}`)
      .then(setInv)
      .catch((e) => {
        toastError(e);
        onClose();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const infinite = balance === -1;
  const short = inv && balance !== undefined && !infinite && balance < inv.amount;
  async function pay() {
    setBusy(true);
    try {
      const r = await post<InvoicePayResult>(`/api/invoices/${id}/pay`);
      setBankBalance(r.balance);
      toast(t.bots.payDone);
      onClose();
    } catch (e) {
      toastError(e);
      get<InvoiceDTO>(`/api/invoices/${id}`).then(setInv).catch(() => {});
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t.bots.payTitle}
      onClose={onClose}
      footer={
        inv?.status === 'pending' ? (
          <>
            <button className="btn text" onClick={onClose}>
              {t.common.cancel}
            </button>
            <button className="btn text" disabled={busy || !!short} onClick={() => void pay()}>
              {busy ? <Spinner size={16} /> : t.bots.payButton(inv.amount)}
            </button>
          </>
        ) : (
          <button className="btn text" onClick={onClose}>
            {t.common.close}
          </button>
        )
      }
    >
      {!inv ? (
        <Spinner />
      ) : (
        <div className="pay-invoice">
          <Avatar id={inv.bot.id} name={fullName(inv.bot)} fileId={inv.bot.avatarFileId} size={56} />
          <small className="muted-text">{t.bots.payFrom(fullName(inv.bot))}</small>
          <b className="pay-invoice-title">{inv.title}</b>
          {inv.description && <p className="muted-text">{inv.description}</p>}
          <div className="pay-invoice-sum">{t.bank.coins(inv.amount)}</div>
          {inv.status === 'pending' ? (
            <small className={short ? 'danger-text' : 'muted-text'}>
              {t.bots.payBalance}: {balance === undefined ? '…' : infinite ? '∞' : t.bank.coins(balance)}
              {short ? ` — ${t.bots.payNotEnough}` : ''}
            </small>
          ) : (
            <small className="muted-text">{t.bots.payStatus[inv.status] ?? inv.status}</small>
          )}
        </div>
      )}
    </Modal>
  );
}

/** «Добавить в группу»: the groups where the person may add members. */
export function AddBotToGroupModal({ bot, onClose }: { bot: UserDTO; onClose: () => void }) {
  const chats = useStore((s) => s.chats);
  const info = useBotInfo(bot.id, true);
  const [busy, setBusy] = useState<number | null>(null);
  const groups = Object.values(chats)
    .filter((c) => c.type === 'group' && c.me.isMember && c.me.canInvite)
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt);
  async function add(chat: ChatDTO) {
    setBusy(chat.id);
    try {
      const r = await post<{ added: number; restricted: number }>(`/api/chats/${chat.id}/members`, { userIds: [bot.id] });
      if (r.restricted) toast(t.bots.cannotJoinGroups, 'error');
      else {
        toast(t.bots.addedToGroup(`@${bot.username}`, chat.title));
        onClose();
      }
      void fetchChat(chat.id);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  }
  return (
    <Modal title={t.bots.addToGroupTitle} onClose={onClose}>
      {info && !info.canJoinGroups ? (
        <p className="muted-text">{t.bots.cannotJoinGroups}</p>
      ) : groups.length === 0 ? (
        <p className="muted-text">{t.bots.addToGroupEmpty}</p>
      ) : (
        <div className="bot-groups">
          {groups.map((c) => (
            <button key={c.id} className="chat-item compact" disabled={busy !== null} onClick={() => void add(c)}>
              <Avatar id={c.id} name={c.title} fileId={c.avatarFileId} size={40} />
              <div className="chat-item-body">
                <span className="chat-item-title">{c.title}</span>
              </div>
              {busy === c.id ? <Spinner size={18} /> : <Plus size={18} />}
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
