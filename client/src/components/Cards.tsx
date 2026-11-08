import type { ChatDTO, FileDTO, MemberDTO, MessageDTO, UserDTO } from '@timba/shared';
import { BANK_MESSAGE_MAX, CHECKLIST_MAX_ITEMS } from '@timba/shared';
import { Check, Coins, Lock, Plus, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { get, post } from '../lib/api';
import { fullName } from '../lib/format';
import { addMessage, loadBank, replaceMessage, setBankBalance, toastError, useStore } from '../store';
import { Avatar, Modal, Spinner, Toggle } from './ui';
import { t } from '../strings';
import { UserName } from './UserName';

const digits = (v: string) => v.replace(/\D/g, '').slice(0, 9);

// ---------- cards in the chat ----------

/** 💸 ТК sent right in the chat. */
export function TransferCard({ msg, mine }: { msg: MessageDTO; mine: boolean }) {
  const tr = msg.transfer!;
  const other = mine ? tr.to : tr.from;
  return (
    <div className="card-transfer">
      <div className="card-transfer-sum">
        <Coins size={22} /> {tr.amount} ТК
      </div>
      <small>{other ? (mine ? t.cards.transferTo(fullName(other)) : t.cards.transferFrom(fullName(other))) : ''}</small>
    </div>
  );
}

/** 💰 "Скинуться": progress towards the goal and a button to chip in. */
export function FundCard({ msg }: { msg: MessageDTO }) {
  const fund = msg.fund!;
  const meId = useStore((s) => s.me?.id);
  const canManage = useStore((s) => {
    const c = s.chats[msg.chatId];
    return fund.creatorId === meId || !!c?.me.rights.deleteMessages;
  });
  const [open, setOpen] = useState(false);
  const pct = fund.goal ? Math.min(100, (fund.collected / fund.goal) * 100) : null;
  const reached = !!fund.goal && fund.collected >= fund.goal;

  async function close() {
    try {
      replaceMessage(await post<MessageDTO>(`/api/funds/${fund.id}/close`));
    } catch (e) {
      toastError(e);
    }
  }

  return (
    <div className="card-fund" onClick={(e) => e.stopPropagation()}>
      <div className="card-title">💰 {fund.title}</div>
      <div className="card-fund-sum">{t.cards.fundOf(fund.collected, fund.goal)}</div>
      {pct !== null && (
        <div className="card-bar">
          <i style={{ width: `${pct}%` }} />
        </div>
      )}
      {/* nobody has given yet: no empty row */}
      {(fund.recent.length > 0 || fund.contributors > 0) && (
        <div className="card-fund-people">
          {fund.recent.map((r) => (
            <Avatar key={r.user.id} id={r.user.id} name={fullName(r.user)} fileId={r.user.avatarFileId} size={20} />
          ))}
          <small>{fund.contributors ? t.cards.fundPeople(fund.contributors) : ''}</small>
        </div>
      )}
      {fund.closed ? (
        <div className="card-note">
          <Lock size={14} /> {reached ? t.cards.fundDone : t.cards.fundClosed}
        </div>
      ) : (
        <div className="card-actions">
          {fund.creatorId !== meId && (
            <button className="btn small primary" onClick={() => setOpen(true)}>
              {t.cards.chipIn}
            </button>
          )}
          {canManage && (
            <button className="btn small" onClick={() => void close()}>
              {t.cards.fundClose}
            </button>
          )}
        </div>
      )}
      {reached && !fund.closed && <div className="card-note">{t.cards.fundDone}</div>}
      {open && <ChipInModal fundId={fund.id} title={fund.title} onClose={() => setOpen(false)} />}
    </div>
  );
}

function ChipInModal({ fundId, title, onClose }: { fundId: number; title: string; onClose: () => void }) {
  const bank = useStore((s) => s.bank);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!bank) void loadBank();
  }, [bank]);
  const n = Number(amount);
  const tooMuch = !!bank && bank.balance !== -1 && n > bank.balance;
  return (
    <Modal
      title={t.cards.chipInTitle(title)}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button
            className="btn text"
            disabled={!n || tooMuch || busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await post<{ balance: number; message: MessageDTO }>(`/api/funds/${fundId}/contribute`, { amount: n });
                setBankBalance(r.balance);
                replaceMessage(r.message);
                onClose();
              } catch (e) {
                toastError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            {t.cards.chipIn}
          </button>
        </>
      }
    >
      {bank && (
        <div className="bank-mini">
          {t.bank.balance}: <b>{t.bank.coins(bank.balance)}</b>
        </div>
      )}
      <label className="field">
        <span>{t.cards.amount}</span>
        <input autoFocus inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value))} />
      </label>
      {tooMuch && <div className="danger-text small">{t.bank.notEnough}</div>}
    </Modal>
  );
}

/** ☑️ A shared list: everybody ticks items off and sees who did it. */
export function ChecklistCard({ msg }: { msg: MessageDTO }) {
  const list = msg.checklist!;
  const meId = useStore((s) => s.me?.id);
  const isMember = useStore((s) => !!s.chats[msg.chatId]?.me.isMember);
  const [text, setText] = useState('');
  const done = list.items.filter((i) => i.doneBy).length;
  const canAdd = isMember && (list.othersCanAdd || list.creatorId === meId) && list.items.length < CHECKLIST_MAX_ITEMS;

  async function toggle(itemId: number) {
    try {
      replaceMessage(await post<MessageDTO>(`/api/checklists/${list.id}/items/${itemId}/toggle`));
    } catch (e) {
      toastError(e);
    }
  }

  async function add() {
    const value = text.trim();
    if (!value) return;
    try {
      replaceMessage(await post<MessageDTO>(`/api/checklists/${list.id}/items`, { text: value }));
      setText('');
    } catch (e) {
      toastError(e);
    }
  }

  return (
    <div className="card-checklist" onClick={(e) => e.stopPropagation()}>
      <div className="card-title">{list.title}</div>
      <small className="muted-text">{t.cards.checklistDone(done, list.items.length)}</small>
      <div className="checklist-items">
        {list.items.map((i) => (
          <button key={i.id} className={`checklist-item${i.doneBy ? ' done' : ''}`} disabled={!isMember} onClick={() => void toggle(i.id)}>
            <span className="checkbox">{i.doneBy && <Check size={14} />}</span>
            <span className="checklist-text">{i.text}</span>
            {i.doneBy && (
              <Avatar id={i.doneBy.id} name={fullName(i.doneBy)} fileId={i.doneBy.avatarFileId} size={18} />
            )}
          </button>
        ))}
      </div>
      {canAdd && (
        <div className="checklist-add">
          <Plus size={16} />
          <input
            value={text}
            maxLength={200}
            placeholder={t.cards.checklistNew}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void add();
              }
            }}
          />
          {text.trim() && (
            <button className="icon-btn accent" onClick={() => void add()}>
              <Send size={16} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** "Aa" under a voice or round message: the text, fetched once and kept. */
export function TranscribeButton({ f }: { f: FileDTO }) {
  const enabled = useStore((s) => !!s.status?.transcription);
  const [text, setText] = useState<string | null>(f.transcript ?? null);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!enabled && !f.transcript) return null;

  async function run() {
    if (text !== null) return setShown(!shown);
    setBusy(true);
    try {
      const r = await post<{ text: string }>(`/api/files/${f.id}/transcribe`);
      setText(r.text);
      setShown(true);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="transcribe" onClick={(e) => e.stopPropagation()}>
      <button className={`transcribe-btn${shown ? ' on' : ''}`} title={shown ? t.cards.hideText : t.cards.transcribe} onClick={() => void run()}>
        {busy ? <Spinner size={14} /> : 'Aa'}
      </button>
      {shown && text !== null && <div className="transcript">{text || <i className="muted-text">{t.cards.emptyTranscript}</i>}</div>}
    </div>
  );
}

// ---------- creating ----------

/** Send ТК to the peer, or to a member of the group. */
export function CoinsModal({ chat, onClose, onSent }: { chat: ChatDTO; onClose: () => void; onSent: () => void }) {
  const meId = useStore((s) => s.me!.id);
  const bank = useStore((s) => s.bank);
  const [members, setMembers] = useState<UserDTO[] | null>(chat.type === 'private' && chat.peer ? [chat.peer] : null);
  const [to, setTo] = useState<UserDTO | null>(chat.type === 'private' ? chat.peer : null);
  const [amount, setAmount] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [review, setReview] = useState<{ recipient: UserDTO; amount: number; comment: string } | null>(null);

  useEffect(() => {
    if (!bank) void loadBank();
    if (chat.type !== 'private') {
      get<MemberDTO[]>(`/api/chats/${chat.id}/members`)
        .then((list) => setMembers(list.map((m) => m.user).filter((u) => u.id !== meId)))
        .catch(toastError);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.id]);

  const n = Number(amount);
  const tooMuch = !!bank && bank.balance !== -1 && n > bank.balance;

  async function send() {
    if (!review || sending.current) return;
    if (!Number.isSafeInteger(review.amount) || review.amount <= 0 || !bank || (bank.balance !== -1 && review.amount > bank.balance)) return;
    sending.current = true;
    setBusy(true);
    try {
      const m = await post<MessageDTO>(`/api/chats/${chat.id}/send-coins`, { toUserId: review.recipient.id, amount: review.amount, comment: review.comment });
      addMessage(m, { fromSelf: true });
      void loadBank();
      onClose();
      onSent();
    } catch (e) {
      toastError(e);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  if (review) return (
    <Modal key="review" title="Подтвердите перевод" dismissible={!busy} onClose={() => { if (!sending.current) setReview(null); }} className="coins-confirm-modal"
      footer={<>
        <button className="btn" disabled={busy} onClick={() => setReview(null)}>{t.common.back}</button>
        <button className="btn primary" disabled={busy || !bank || (bank.balance !== -1 && review.amount > bank.balance)} onClick={() => void send()}>
          {busy ? <Spinner size={18} /> : t.cards.send(review.amount)}
        </button>
      </>}>
      <div className="coins-review-recipient">
        <Avatar id={review.recipient.id} name={fullName(review.recipient)} fileId={review.recipient.avatarFileId} size={52} />
        <div><strong>{fullName(review.recipient)}</strong><div className="muted-text">@{review.recipient.username}</div></div>
      </div>
      <div className="coins-review-amount">{t.bank.coins(review.amount)}</div>
      {review.comment && <p className="pre-wrap coins-review-comment">{review.comment}</p>}
      <p className="muted-text">Перевод будет отправлен сообщением в этот чат. Проверьте получателя и сумму перед подтверждением.</p>
      {bank && bank.balance !== -1 && review.amount > bank.balance && <div className="danger-text">{t.bank.notEnough}</div>}
    </Modal>
  );

  return (
    <Modal key="edit" title={t.cards.coinsTitle} onClose={onClose} className="topup-modal">
      {bank && (
        <div className="bank-mini">
          {t.bank.balance}: <b>{t.bank.coins(bank.balance)}</b>
        </div>
      )}
      {chat.type !== 'private' && (
        <>
          <div className="settings-caption">{t.cards.whom}</div>
          {!members ? (
            <Spinner />
          ) : (
            <div className="coins-members">
              {members.map((u) => (
                <button key={u.id} className={`pill${to?.id === u.id ? ' on' : ''}`} onClick={() => setTo(u)}>
                  <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={20} />
                  <UserName user={u} />
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <label className="field">
        <span>{t.cards.amount}</span>
        <input autoFocus inputMode="numeric" value={amount} placeholder="0" onChange={(e) => setAmount(digits(e.target.value))} />
      </label>
      {tooMuch && <div className="danger-text small">{t.bank.notEnough}</div>}
      <label className="field">
        <span>{t.cards.comment}</span>
        <input value={comment} maxLength={BANK_MESSAGE_MAX} onChange={(e) => setComment(e.target.value)} />
      </label>
      <button className="btn primary block" disabled={!to || !bank || !Number.isSafeInteger(n) || n <= 0 || tooMuch || busy} onClick={() => { if (to) setReview({ recipient: to, amount: n, comment: comment.trim() }); }}>
        Продолжить
      </button>
    </Modal>
  );
}

export function FundCreateModal({ chat, onClose, onSent }: { chat: ChatDTO; onClose: () => void; onSent: () => void }) {
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={t.cards.fundTitle} onClose={onClose} className="topup-modal">
      <label className="field">
        <span>{t.cards.fundWhat}</span>
        <input autoFocus value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="field">
        <span>{t.cards.fundGoal}</span>
        <input inputMode="numeric" value={goal} onChange={(e) => setGoal(digits(e.target.value))} />
      </label>
      <button
        className="btn primary block"
        disabled={!title.trim() || busy}
        onClick={async () => {
          setBusy(true);
          try {
            addMessage(await post<MessageDTO>(`/api/chats/${chat.id}/funds`, { title, goal: goal ? Number(goal) : null }), { fromSelf: true });
            onClose();
            onSent();
          } catch (e) {
            toastError(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        {t.cards.fundCreate}
      </button>
    </Modal>
  );
}

export function ChecklistCreateModal({ chat, onClose, onSent }: { chat: ChatDTO; onClose: () => void; onSent: () => void }) {
  const [title, setTitle] = useState('');
  const [items, setItems] = useState(['', '']);
  const [othersCanAdd, setOthersCanAdd] = useState(true);
  const [busy, setBusy] = useState(false);
  const filled = items.map((i) => i.trim()).filter(Boolean);
  return (
    <Modal title={t.cards.checklistTitle} onClose={onClose} className="topup-modal">
      <label className="field">
        <span>{t.cards.checklistName}</span>
        <input autoFocus value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="checklist-edit">
        {items.map((v, i) => (
          <div key={i} className="checklist-edit-row">
            <input
              value={v}
              maxLength={200}
              placeholder={t.cards.checklistItem(i + 1)}
              onChange={(e) => setItems(items.map((x, j) => (j === i ? e.target.value : x)))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && items.length < CHECKLIST_MAX_ITEMS) {
                  e.preventDefault();
                  setItems([...items, '']);
                }
              }}
            />
            {items.length > 1 && (
              <button className="icon-btn" onClick={() => setItems(items.filter((_, j) => j !== i))}>
                <X size={16} />
              </button>
            )}
          </div>
        ))}
        {items.length < CHECKLIST_MAX_ITEMS && (
          <button className="btn text small" onClick={() => setItems([...items, ''])}>
            <Plus size={14} /> {t.cards.checklistAdd}
          </button>
        )}
      </div>
      {chat.type !== 'channel' && (
        <div className="settings-row">
          <span>{t.cards.checklistOthers}</span>
          <Toggle checked={othersCanAdd} onChange={setOthersCanAdd} />
        </div>
      )}
      <button
        className="btn primary block"
        disabled={!title.trim() || !filled.length || busy}
        onClick={async () => {
          setBusy(true);
          try {
            addMessage(await post<MessageDTO>(`/api/chats/${chat.id}/checklists`, { title, items: filled, othersCanAdd }), {
              fromSelf: true,
            });
            onClose();
            onSent();
          } catch (e) {
            toastError(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        {t.cards.checklistCreate}
      </button>
    </Modal>
  );
}
