import type { GiftCatalogItem, GiftListingDTO, GiftParty, GiftReceipt } from '@timba/shared';
import { ArrowRight } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, get } from '../../lib/api';
import { type GiftInput, sendGiftCommand } from '../../lib/gifts';
import { loadBank, useStore } from '../../store';
import { t } from '../../strings';
import { TopUpModal } from '../PupsoBank';
import { Modal } from '../ui';
import { GiftArt, GiftTraits } from './GiftArt';

export function giftError(error: unknown) {
  return error instanceof Error ? error.message : t.gifts.error;
}

export function GiftTarget({ recipient, onChange, me, disabled }: {
  recipient?: GiftParty; onChange: (target?: GiftParty) => void; me: GiftParty; disabled?: boolean;
}) {
  const [username, setUsername] = useState('');
  const [error, setError] = useState('');
  const [searching, setSearching] = useState(false);
  const request = useRef(0);

  async function resolve() {
    const seq = ++request.current;
    setError('');
    setSearching(true);
    try {
      const party = await get<GiftParty>(`/api/gifts/recipient?username=${encodeURIComponent(username.trim())}`);
      if (seq === request.current) onChange(party);
    } catch (e) {
      if (seq === request.current) setError(giftError(e));
    } finally {
      if (seq === request.current) setSearching(false);
    }
  }

  return (
    <div className="gift-target">
      <span className="muted-text">{t.gifts.recipient}</span>
      {recipient && <strong>{recipient.name}{recipient.username ? ` · @${recipient.username}` : ''}</strong>}
      <div className="gift-input-row">
        <input aria-label={t.gifts.username} placeholder="@username" value={username} disabled={disabled}
          onChange={e => { request.current++; setSearching(false); setError(''); setUsername(e.target.value); }}
          onKeyDown={e => { if (e.key === 'Enter' && username.trim() && !searching) { e.preventDefault(); void resolve(); } }} />
        <button className="btn" type="button" disabled={!username.trim() || searching || disabled} onClick={() => void resolve()}>
          {t.gifts.find}
        </button>
        {recipient?.type !== 'user' || recipient.id !== me.id ? (
          <button className="btn text" type="button" disabled={disabled}
            onClick={() => { request.current++; setSearching(false); setError(''); onChange(me); }}>{t.gifts.self}</button>
        ) : null}
      </div>
      {error && <p className="gift-error" role="alert">{error}</p>}
    </div>
  );
}

export type CheckoutItem = { item: GiftCatalogItem; lot?: never } | { lot: GiftListingDTO; item?: never };

export function GiftPurchase({ choice, target, me, close, closeAll, onStale }: {
  choice: CheckoutItem; target: GiftParty; me: GiftParty; close: () => void; closeAll: () => void; onStale: () => void;
}) {
  const { item, lot } = choice;
  const [recipient, setRecipient] = useState<GiftParty | undefined>(target);
  const [greeting, setGreeting] = useState('');
  const [prepay, setPrepay] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [review, setReview] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [topup, setTopup] = useState(0);
  const [receipt, setReceipt] = useState<GiftReceipt>();
  const lock = useRef(false);
  const bank = useStore(s => s.bank);
  const navigate = useNavigate();
  const price = lot?.price ?? item!.price;
  const prepaid = prepay ? item?.upgradePrice ?? 0 : 0;
  const total = price + prepaid;

  async function purchase() {
    if (!recipient || lock.current) return;
    const { type, id } = recipient;
    const owner = { type, id };
    const command: GiftInput = lot ? { action: 'buyLot', lot: lot.id, revision: lot.revision, price, recipient: owner }
      : { action: 'buy', release: item!.release, version: item!.version, total, recipient: owner, prepay, anonymous, greeting: greeting.trim() };
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      setReceipt(await sendGiftCommand(me.id, command));
      void loadBank();
    } catch (e) {
      setError(giftError(e));
      if (e instanceof ApiError) {
        if (e.code === 'insufficient_funds') {
          const details = e.data as { shortfall?: number } | null;
          setTopup(details?.shortfall ?? Math.max(1, total - (bank?.balance ?? 0)));
        }
        if (['gift_price_changed', 'gift_lot_changed', 'gift_sale_closed', 'gift_sold_out'].includes(e.code)) setStale(true);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <Modal title={receipt ? t.gifts.purchased : review ? t.gifts.review : lot?.card.title ?? item!.title}
        onClose={close} dismissible={!busy} className="gift-dialog"
        footer={receipt ? (
          <button className="btn primary" onClick={() => { closeAll(); navigate(`/c/${receipt.chatId}`); }}>
            {t.gifts.openReceipt} <ArrowRight size={16} />
          </button>
        ) : (
          <>
            <button className="btn text" disabled={busy} onClick={() => {
              if (stale) onStale();
              else if (review) { setReview(false); setError(''); }
              else close();
            }}>{stale ? t.gifts.reloadPrices : review ? t.common.back : t.common.cancel}</button>
            {!stale && <button className="btn primary" disabled={busy || !recipient} onClick={() => review ? void purchase() : setReview(true)}>
              {review ? t.gifts.pay(total) : t.gifts.continue}
            </button>}
          </>
        )}>
        <div className="gift-stack">
          <GiftArt gift={lot?.card ?? item!} large />
          {lot && <GiftTraits gift={lot.card} />}
          {receipt ? <p role="status">{t.gifts.delivered(recipient!.name)}</p> : (
            <>
              {!review && <GiftTarget recipient={recipient} onChange={setRecipient} me={me} />}
              {!review && item && (
                <>
                  <label className="field"><span>{t.gifts.greeting}</span>
                    <textarea rows={2} maxLength={500} value={greeting} onChange={e => setGreeting(e.target.value)} />
                  </label>
                  <label className="gift-check"><input type="checkbox" checked={anonymous} onChange={e => setAnonymous(e.target.checked)} />
                    {t.gifts.anonymous}</label>
                  {item.upgradePrice !== null && (
                    <label className="gift-check"><input type="checkbox" checked={prepay} onChange={e => setPrepay(e.target.checked)} />
                      {t.gifts.prepay(item.upgradePrice)}</label>
                  )}
                </>
              )}
              {review && <p className="gift-review-recipient"><span className="muted-text">{t.gifts.recipient}</span> <strong>{recipient?.name}</strong></p>}
              <dl className="gift-spec">
                <div><dt>{t.gifts.price}</dt><dd>{t.gifts.coins(price)}</dd></div>
                {item?.upgradePrice != null && <div><dt>{t.gifts.prepayment}</dt><dd>{t.gifts.coins(prepaid)}</dd></div>}
                <div><dt>{t.gifts.total}</dt><dd><strong>{t.gifts.coins(total)}</strong></dd></div>
              </dl>
              {error && <p className="gift-error" role="alert">{error}</p>}
            </>
          )}
        </div>
      </Modal>
      {topup > 0 && <TopUpModal initialAmount={topup} onClose={() => { setTopup(0); void loadBank(); }} />}
    </>
  );
}
