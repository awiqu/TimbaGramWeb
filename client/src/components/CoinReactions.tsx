import type { CoinReactionSummary, CoinReactionsDTO, CoinReactorDTO, MessageDTO } from '@timba/shared';
import { EV } from '@timba/shared';
import { Coins, Pencil, Trophy } from 'lucide-react';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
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
const SLIDER_LIMIT = 10_000;
const sliderAmounts = [
  { from: 1, to: 25, step: 1 }, { from: 30, to: 100, step: 5 }, { from: 125, to: 500, step: 25 },
  { from: 550, to: 1000, step: 50 }, { from: 1100, to: 3000, step: 100 }, { from: 3250, to: SLIDER_LIMIT, step: 250 },
].flatMap(({ from, to, step }) => Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step));
const sparks = [
  [8, 67, 7, 0], [18, 33, 10, 170], [27, 78, 5, 310], [33, 18, 5, 290], [39, 48, 8, 80],
  [56, 75, 8, 110], [62, 23, 11, 200], [72, 46, 5, 330], [82, 66, 11, 20], [92, 31, 6, 250],
];
const number = (amount: number) => amount.toLocaleString('ru-RU');
const consentKey = (userId: number) => `tg:quick-coin-reactions:${userId}`;
const hasConsent = (userId: number) => {
  try { return localStorage.getItem(consentKey(userId)) === '1'; } catch { return false; }
};
function saveConsent(userId: number, value: boolean) {
  try { localStorage.setItem(consentKey(userId), value ? '1' : '0'); } catch { /* private mode */ }
}

function CoinReactionSlider({ amount, max, valid, locked, onChange }: {
  amount: string; max: number; valid: boolean; locked: boolean; onChange: (amount: string) => void;
}) {
  const stops = useMemo(() => [...sliderAmounts.filter(value => value < max), max], [max]);
  const last = stops.length - 1;
  const value = valid ? Number(amount) : 1;
  const next = stops.findIndex(stop => stop >= value);
  let index = next < 0 ? last : next;
  if (next > 0 && value - stops[next - 1]! < stops[next]! - value) index = next - 1;
  const progress = last ? index / last : 0;
  return (
    <div className="coin-reaction-picker" style={{ '--progress': progress, '--digits': Math.max(1, amount.length) } as CSSProperties}>
      <div className="coin-reaction-slider-area">
        <div className="coin-reaction-sparks" aria-hidden="true">
          {sparks.map(([x, y, size, delay]) => <i key={x} style={{ left: `${x}%`, top: `${y}%`, width: size, animationDelay: `${delay}ms` }} />)}
        </div>
        <label className="coin-reaction-amount">
          <Coins size={20} aria-hidden="true" />
          <input type="text" inputMode="numeric" value={amount} maxLength={7} disabled={locked}
            aria-label={t.coinReactions.amount} aria-invalid={!valid} onChange={e => onChange(e.target.value)} />
          <span aria-hidden="true">ТК</span>
          {!locked && <Pencil size={12} className="coin-reaction-edit" aria-hidden="true" />}
        </label>
        <div className="coin-reaction-rail">
          <div className="coin-reaction-fill" aria-hidden="true" />
          <div className="coin-reaction-thumb" aria-hidden="true" />
          <input className="coin-reaction-slider" type="range" min={0} max={last} value={index}
            aria-label={t.coinReactions.slider} aria-valuetext={t.coinReactions.amountValue(stops[index]!)}
            disabled={locked || last === 0} onChange={e => onChange(String(stops[e.target.valueAsNumber]))} />
        </div>
      </div>
      <div className="coin-reaction-scale" aria-hidden="true"><span>1 ТК</span><span>{number(max)} ТК</span></div>
    </div>
  );
}

function CoinReactionLeader({ entry, rank }: { entry: CoinReactorDTO; rank: number }) {
  return <li>
    <span className="coin-reaction-rank" aria-hidden="true">{rank}</span>
    <Avatar id={entry.user.id} name={fullName(entry.user)} fileId={entry.user.avatarFileId} size={rank <= 3 ? 48 : 28} />
    <span className="coin-reaction-user"><UserName user={entry.user} /></span>
    <strong>{number(entry.amount)} ТК</strong>
  </li>;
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
  const sliderMax = Math.max(1, Math.min(SLIDER_LIMIT, infinite ? SLIDER_LIMIT : data?.balance ?? 0));
  const noFunds = !!data && !infinite && valid && data.balance < value && !uncertain;
  const canPay = reactionsEnabled && !!data?.canSend;
  const reason = data?.unavailableReason;
  const unavailable = reason && reason !== 'unavailable' ? t.coinReactions.unavailableReasons[reason] : t.coinReactions.unavailable;
  const leader = data?.top[0];
  const leadAmount = !uncertain && canPay && data && leader && leader.user.id !== userId ? leader.amount - data.mine + 1 : 0;
  const projectedLead = valid && !noFunds && value >= leadAmount;
  return (
    <Modal title={<><span className="coin-reaction-emblem"><Coins size={21} aria-hidden="true" /></span> {t.coinReactions.title}</>}
      onClose={onClose} className="coin-reaction-modal" dismissible={!busy}
      footer={(uncertain || canPay) && <button className="btn primary coin-reaction-submit" disabled={busy || (!uncertain && (loading || !!loadError || !valid || noFunds))}
        onClick={async () => {
          const result = await onSend(value);
          if (result) { saveConsent(userId, quick); onClose(); }
        }}>{busy ? <Spinner /> : uncertain ? t.coinReactions.retry : t.coinReactions.send(valid ? value : 0)}</button>}>
      <div className="coin-reaction-body">
        {loading && !data && <Spinner />}
        {data && <>
          <div className="coin-reaction-totals"><span className="coin-reaction-balance">{t.coinReactions.balance(data.balance)}</span><span>{t.coinReactions.total(data.total)}</span></div>
          {!!data.mine && <p className="muted">{t.coinReactions.mine(data.mine)}</p>}
          {(canPay || uncertain) ? <>
            <CoinReactionSlider amount={enteredAmount} max={sliderMax} valid={valid} locked={busy || !!uncertain} onChange={setAmount} />
            <div className="coin-reaction-presets">
              {[1, 10, 50, 100, 500].map(preset => <button key={preset} type="button" aria-pressed={valid && value === preset}
                disabled={busy || !!uncertain || (!infinite && preset > data.balance)} onClick={() => setAmount(String(preset))}>{number(preset)}</button>)}
            </div>
            <p className="coin-reaction-explain">{t.coinReactions.explain}</p>
            {!valid && <p className="error-text" role="alert">{t.coinReactions.invalidAmount}</p>}
            {noFunds && <p className="error-text" role="alert">{t.coinReactions.noFunds}</p>}
          </> : <p className="muted">{unavailable}</p>}
          <h3 className="coin-reaction-leaderboard-title"><Trophy size={17} aria-hidden="true" />{t.coinReactions.leaderboard}</h3>
          {data.top.length ? <>
            <ol className="coin-reaction-leaderboard">{data.top.slice(0, 3).map((entry, index) => <CoinReactionLeader key={entry.user.id} entry={entry} rank={index + 1} />)}</ol>
            {data.top.length > 3 && <details className="coin-reaction-more">
              <summary tabIndex={0}>{t.coinReactions.moreLeaders}</summary>
              <ol start={4}>{data.top.slice(3).map((entry, index) => <CoinReactionLeader key={entry.user.id} entry={entry} rank={index + 4} />)}</ol>
            </details>}
            {leadAmount > 0 && leadAmount <= MAX_AMOUNT && <p className="coin-reaction-projection">
              {projectedLead ? t.coinReactions.projectedLead : t.coinReactions.leadAmount(leadAmount)}
            </p>}
          </> : <p className="coin-reaction-empty muted">{canPay ? t.coinReactions.empty : t.coinReactions.noReactions}</p>}
          {(canPay || uncertain) && <div className="coin-reaction-options">
            <label className="coin-reaction-consent"><input type="checkbox" checked={quick} disabled={busy} onChange={e => setQuick(e.target.checked)} />{t.coinReactions.quickConsent}</label>
            {hasConsent(userId) && <button className="coin-reaction-reset" disabled={busy} onClick={() => { saveConsent(userId, false); setQuick(false); }}>{t.coinReactions.disableQuick}</button>}
          </div>}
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
