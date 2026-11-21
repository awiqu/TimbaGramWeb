import type { CoinReactionSummary, CoinReactionsDTO, MessageDTO } from '@timba/shared';
import { EV } from '@timba/shared';
import { Coins, Trophy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { get } from '../lib/api';
import { mergeCoinReactionSummary, pendingCoinReaction, sendCoinReaction } from '../lib/coinReactions';
import { fullName } from '../lib/format';
import { getSocket } from '../lib/socket';
import { mapMessage, setBankBalance, toast, useStore } from '../store';
import { t } from '../strings';
import { Avatar, Modal, Spinner } from './ui';
import { UserName } from './UserName';
import './CoinReactions.css';

const MAX_AMOUNT = 1_000_000;
const number = (amount: number) => amount.toLocaleString('ru-RU');
const consentKey = (userId: number) => `tg:quick-coin-reactions:${userId}`;
const hasConsent = (userId: number) => {
  try { return localStorage.getItem(consentKey(userId)) === '1'; } catch { return false; }
};
function saveConsent(userId: number, value: boolean) {
  try { localStorage.setItem(consentKey(userId), value ? '1' : '0'); } catch { /* private mode */ }
}

/** A financial reaction has its own gesture: it never starts the message's menu/swipe. */
export function CoinReactionButton({ msg, reactionsEnabled, onChange }: {
  msg: MessageDTO; reactionsEnabled: boolean; onChange?: (summary: CoinReactionSummary) => void;
}) {
  const userId = useStore(s => s.me?.id ?? 0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const gesture = useRef<{ x: number; y: number; pointer: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClick = useRef(false);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    gesture.current = null;
  };
  useEffect(() => clear, []);
  const total = msg.coinReactions?.total ?? 0;
  const canQuickSend = reactionsEnabled && msg.coinReactions?.canSend === true;
  const quickMode = canQuickSend && hasConsent(userId) && !pendingCoinReaction(userId, msg.id);
  const send = async (amount: number) => {
    if (pending.current) return null;
    pending.current = true;
    setBusy(true); setError('');
    try {
      const result = await sendCoinReaction(userId, msg.id, amount);
      if (useStore.getState().me?.id !== userId) return null;
      const summary = mergeCoinReactionSummary(undefined, result);
      mapMessage(msg.id, m => ({ ...m, coinReactions: mergeCoinReactionSummary(m.coinReactions, summary) }));
      onChange?.(summary);
      setBankBalance(result.balance);
      toast(t.coinReactions.sent);
      return result;
    } catch (e) {
      setError(e instanceof Error ? e.message : t.errors.network);
      setOpen(true);
      return null;
    } finally { pending.current = false; setBusy(false); }
  };
  if (!userId || msg.id <= 0 || (!reactionsEnabled && total <= 0)) return null;
  const action = quickMode ? t.coinReactions.quick : canQuickSend ? t.coinReactions.show : t.coinReactions.view;
  return (
    <span className="coin-reaction-control" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
      onTouchStart={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()} onTouchMove={e => e.stopPropagation()}>
      <button type="button" className={`reaction-chip coin-reaction-chip${total === 0 ? ' is-empty' : ''}${msg.coinReactions?.mine ? ' mine' : ''}`}
        aria-label={`${action}. ${t.coinReactions.total(total)}`} title={quickMode ? t.coinReactions.hint : action}
        aria-haspopup="dialog" aria-busy={busy} aria-disabled={busy}
        onPointerDown={e => {
          e.stopPropagation();
          if (pending.current || !e.isPrimary || e.button !== 0) return;
          clear(); suppressClick.current = false;
          gesture.current = { x: e.clientX, y: e.clientY, pointer: e.pointerId };
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer ended before capture */ }
          timer.current = setTimeout(() => {
            suppressClick.current = true;
            setOpen(true); navigator.vibrate?.(15);
          }, 450);
        }}
        onPointerMove={e => {
          const start = gesture.current;
          if (start && (e.pointerId !== start.pointer || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10)) {
            clear(); suppressClick.current = true;
          }
        }}
        onPointerUp={e => {
          e.stopPropagation();
          const bounds = e.currentTarget.getBoundingClientRect();
          if (e.clientX < bounds.left || e.clientX > bounds.right || e.clientY < bounds.top || e.clientY > bounds.bottom) {
            suppressClick.current = true;
          }
          clear();
        }}
        onPointerCancel={() => { clear(); suppressClick.current = true; }}
        onLostPointerCapture={clear}
        onContextMenu={e => { e.preventDefault(); e.stopPropagation(); clear(); suppressClick.current = true; if (!pending.current) setOpen(true); }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' || (e.key === 'Enter' && e.shiftKey)) {
            e.preventDefault(); e.stopPropagation(); if (!pending.current) setOpen(true);
          }
        }}
        onClick={e => {
          e.stopPropagation();
          if (pending.current || open) return;
          if (e.detail > 0 && suppressClick.current) { suppressClick.current = false; return; }
          if (!quickMode) setOpen(true);
          else void send(1);
        }}>
        <Coins size={15} aria-hidden="true" />
        <span>{number(total)} <small>ТК</small></span>
      </button>
      {open && <CoinReactionModal msg={msg} userId={userId} busy={busy} reactionsEnabled={reactionsEnabled} paymentError={error}
        onSend={send} onClose={() => { if (!pending.current) { setOpen(false); setError(''); } }} />}
    </span>
  );
}

function CoinReactionModal({ msg, userId, busy, reactionsEnabled, paymentError, onSend, onClose }: {
  msg: MessageDTO; userId: number; busy: boolean; reactionsEnabled: boolean; paymentError: string;
  onSend: (amount: number) => Promise<CoinReactionsDTO | null>; onClose: () => void;
}) {
  const uncertain = pendingCoinReaction(userId, msg.id);
  const [amount, setAmount] = useState(String(uncertain?.amount ?? 1));
  const [quick, setQuick] = useState(() => hasConsent(userId));
  const [data, setData] = useState<CoinReactionsDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    get<CoinReactionsDTO>(`/api/messages/${msg.id}/coin-reactions`).then(result => {
      if (active) { setData(result); setLoadError(''); }
    }).catch(e => { if (active) setLoadError(e instanceof Error ? e.message : t.coinReactions.loadingFailed); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [msg.id, reactionsEnabled, revision]);
  useEffect(() => {
    const socket = getSocket();
    const refresh = (event: { messageId: number }) => { if (event.messageId === msg.id) setRevision(v => v + 1); };
    const onConnect = () => setRevision(v => v + 1);
    socket?.on(EV.coinReactions, refresh);
    socket?.on('connect', onConnect);
    return () => { socket?.off(EV.coinReactions, refresh); socket?.off('connect', onConnect); };
  }, [msg.id]);
  const enteredAmount = uncertain ? String(uncertain.amount) : amount;
  const value = Number(enteredAmount);
  const valid = /^\d+$/.test(enteredAmount) && Number.isSafeInteger(value) && value >= 1 && value <= MAX_AMOUNT;
  const infinite = data?.balance === -1;
  const sliderMax = Math.max(1, Math.min(1000, infinite ? 1000 : data?.balance ?? 0));
  const noFunds = !!data && !infinite && valid && data.balance < value && !uncertain;
  const canPay = reactionsEnabled && !!data?.canSend;
  return (
    <Modal title={<><Coins size={21} /> {t.coinReactions.title}</>} onClose={onClose} className="coin-reaction-modal" dismissible={!busy}
      footer={(uncertain || canPay) && <button className="btn primary" disabled={busy || (!uncertain && (loading || !!loadError || !valid || noFunds))}
        onClick={async () => {
          const result = await onSend(value);
          if (result) { saveConsent(userId, quick); onClose(); }
        }}>{busy ? <Spinner /> : uncertain ? t.coinReactions.retry : t.coinReactions.send(valid ? value : 0)}</button>}>
      <div className="coin-reaction-body">
        {(canPay || uncertain) && <p className="coin-reaction-explain">{t.coinReactions.explain}</p>}
        {loading && !data && <Spinner />}
        {data && <>
          <div className="coin-reaction-totals"><strong>{t.coinReactions.total(data.total)}</strong><span>{t.coinReactions.balance(data.balance)}</span></div>
          {!!data.mine && <p className="muted">{t.coinReactions.mine(data.mine)}</p>}
          {(canPay || uncertain) ? <>
            <label className="coin-reaction-amount">{t.coinReactions.amount}
              <input type="text" inputMode="numeric" value={enteredAmount} maxLength={7} disabled={busy || !!uncertain}
                aria-invalid={!valid} onChange={e => setAmount(e.target.value)} />
            </label>
            <div className="coin-reaction-presets">
              {[1, 10, 50, 100, 500].map(preset => <button key={preset} className={value === preset ? 'on' : ''}
                disabled={busy || !!uncertain || (!infinite && preset > data.balance)} onClick={() => setAmount(String(preset))}>{number(preset)}</button>)}
            </div>
            <input className="coin-reaction-slider" type="range" min={1} max={sliderMax}
              value={valid ? Math.min(value, sliderMax) : 1} aria-label={t.coinReactions.amount}
              disabled={busy || !!uncertain || (!infinite && data.balance < 1)} onChange={e => setAmount(e.target.value)} />
            <label className="coin-reaction-consent"><input type="checkbox" checked={quick} disabled={busy} onChange={e => setQuick(e.target.checked)} />{t.coinReactions.quickConsent}</label>
            {hasConsent(userId) && <button className="coin-reaction-reset" disabled={busy} onClick={() => { saveConsent(userId, false); setQuick(false); }}>{t.coinReactions.disableQuick}</button>}
            {!valid && <p className="error-text" role="alert">{t.coinReactions.invalidAmount}</p>}
            {noFunds && <p className="error-text" role="alert">{t.coinReactions.noFunds}</p>}
          </> : <p className="muted">{t.coinReactions.unavailable}</p>}
          <h3 className="coin-reaction-leaderboard-title"><Trophy size={17} />{t.coinReactions.leaderboard}</h3>
          {data.top.length ? <ol className="coin-reaction-leaderboard">{data.top.map((entry, index) => <li key={entry.user.id}>
            <span className="coin-reaction-rank" aria-hidden="true">{index + 1}</span><Avatar id={entry.user.id} name={fullName(entry.user)} fileId={entry.user.avatarFileId} size={32} />
            <span className="coin-reaction-user"><UserName user={entry.user} /></span><strong>{number(entry.amount)} ТК</strong>
          </li>)}</ol> : <p className="muted">{canPay ? t.coinReactions.empty : t.coinReactions.noReactions}</p>}
        </>}
        {!!uncertain && !busy && <p className="coin-reaction-explain" role="status">{t.coinReactions.uncertain}</p>}
        {!!loadError && <>
          <p className="error-text" role="alert">{loadError}</p>
          <button className="btn" disabled={loading || busy} onClick={() => setRevision(v => v + 1)}>{t.coinReactions.reload}</button>
        </>}
        {!!paymentError && <p className="error-text" role="alert">{paymentError}</p>}
      </div>
    </Modal>
  );
}
