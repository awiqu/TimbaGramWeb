import { GIFT_MAX_CHAT_RECIPIENTS, type GiftCatalogItem, type GiftListingDTO, type GiftParty, type GiftReceipt, type GiftRecipient } from '@timba/shared';
import { ArrowRight } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, get } from '../../lib/api';
import { type GiftInput, giftKind, sendGiftCommand } from '../../lib/gifts';
import { loadBank, useStore } from '../../store';
import { t } from '../../strings';
import { TopUpModal } from '../PupsoBank';
import { Modal } from '../ui';
import { GiftFacts, GiftHero } from './GiftArt';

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

export type CheckoutItem = { item: GiftCatalogItem; upgrade?: boolean; lot?: never } | { lot: GiftListingDTO; item?: never; upgrade?: never };

export function GiftPurchase({ choice, target, me, close, closeAll, onStale, chat }: {
  choice: CheckoutItem; target?: GiftParty; me: GiftParty; close: () => void; closeAll: () => void; onStale: () => void;
  chat?: { id: number; recipients: GiftRecipient[]; group: boolean };
}) {
  const { item, lot } = choice;
  const [recipient, setRecipient] = useState<GiftParty | undefined>(target);
  const [selected, setSelected] = useState<number[]>(target ? [target.id] : []);
  const [query, setQuery] = useState('');
  const [greeting, setGreeting] = useState('');
  const [prepay, setPrepay] = useState(!!choice.upgrade);
  const [anonymous, setAnonymous] = useState(false);
  const [review, setReview] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [topup, setTopup] = useState(0);
  const [delivery, setDelivery] = useState<{ receipt: GiftReceipt; names: string }>();
  const receipt = delivery?.receipt;
  const lock = useRef(false);
  const bank = useStore(s => s.bank);
  const navigate = useNavigate();
  const price = lot?.price ?? item!.price;
  const prepaid = prepay ? item?.upgradePrice ?? 0 : 0;
  const recipients = chat ? chat.recipients.filter(party => selected.includes(party.id)) : recipient ? [recipient] : [];
  const total = (price + prepaid) * recipients.length;
  const recipientLimit = lot ? 1 : Math.min(GIFT_MAX_CHAT_RECIPIENTS, item?.remaining ?? Infinity, item?.buyerRemaining ?? Infinity);
  const names = recipients.map(party => party.name).join(', ');
  const visibleRecipients = chat?.recipients.filter(party =>
    `${party.name} ${party.username ? '@' + party.username : ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const requiredKind = lot || (chat && prepay) ? 'collectible' : giftKind(item!);
  const eligible = new Set(chat?.recipients.filter(party => party.accepts?.includes(requiredKind) !== false).map(party => party.id));
  const unavailable = !!chat && selected.some(id => !eligible.has(id));
  const blocked = !recipients.length || recipients.length > recipientLimit || unavailable;
  const canSkipUpgrade = !chat || chat.recipients.some(party => !party.accepts || party.accepts.includes(item ? giftKind(item) : 'collectible'));


  function toggleRecipient(id: number) {
    setSelected(current => {
      if (current.includes(id)) return current.filter(value => value !== id);
      if (lot) return [id];
      return current.length < recipientLimit ? [...current, id] : current;
    });
  }


  async function purchase() {
    if (blocked || lock.current) return;
    const owners = recipients.map(({ type, id }) => ({ type, id }));
    const command: GiftInput = lot
      ? { action: 'buyLot', lot: lot.id, revision: lot.revision, price, recipient: owners[0]!, chatId: chat?.id, greeting: chat ? greeting.trim() : undefined, anonymous: chat ? anonymous : undefined }
      : chat
        ? { action: 'buyChat', chatId: chat.id, release: item!.release, version: item!.version, total,
            recipients: owners, upgrade: prepay, anonymous, greeting: greeting.trim() }
        : { action: 'buy', release: item!.release, version: item!.version, total, recipient: owners[0]!, prepay, anonymous, greeting: greeting.trim() };
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      setDelivery({ receipt: await sendGiftCommand(me.id, command), names });
      void loadBank();
    } catch (e) {
      setError(giftError(e));
      if (e instanceof ApiError) {
        if (e.code === 'insufficient_funds') {
          const details = e.data as { shortfall?: number } | null;
          setTopup(details?.shortfall ?? Math.max(1, total - (bank?.balance ?? 0)));
        }
        if (['gift_price_changed', 'gift_lot_changed', 'gift_sale_closed', 'gift_sold_out', 'gift_recipient', 'gift_chat_recipient'].includes(e.code)) setStale(true);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <Modal title={receipt ? t.gifts.purchased : (chat || review) ? t.gifts.review : lot?.card.title ?? item!.title}
        onClose={close} dismissible={!busy} className="gift-dialog gift-checkout"
        footer={receipt ? (
          <button className="btn primary" onClick={() => {
            closeAll();
            if (receipt.chatId && receipt.chatId !== chat?.id) navigate(`/c/${receipt.chatId}`);
          }}>
            {chat?.id === receipt.chatId ? t.common.done : <>{t.gifts.openReceipt} <ArrowRight size={16} /></>}
          </button>
        ) : (
          <>
            <button className="btn text" disabled={busy} onClick={() => {
              if (stale) onStale();
              else if (review) { setReview(false); setError(''); }
              else close();
            }}>{stale ? t.gifts.reloadPrices : review ? t.common.back : t.common.cancel}</button>
            {!stale && <button className="btn primary" disabled={busy || blocked} onClick={() => chat || review ? void purchase() : setReview(true)}>
              {chat || review ? total ? t.gifts.pay(total) : t.gifts.confirm : t.gifts.continue}
            </button>}
          </>
        )}>
        <GiftHero gift={lot?.card ?? item!} />
        <div className="gift-stack gift-detail-content">
          {lot && <GiftFacts traits={lot.card.traits} />}
          {receipt ? <p role="status">{t.gifts.delivered(delivery!.names)}</p> : (
            <>
              {chat ? (
                chat.group ? <fieldset className="gift-recipient-list">
                  <legend>{t.gifts.recipient} {selected.length > 0 && `· ${selected.length}`}</legend>
                  {chat.recipients.length > 6 && <input aria-label={t.gifts.findMember} placeholder={t.gifts.findMember}
                    value={query} disabled={busy} onChange={e => setQuery(e.target.value)} />}
                  <div className="gift-recipient-options">
                    {visibleRecipients?.map(party => <label key={party.id} className="gift-check">
                      <input type={lot ? 'radio' : 'checkbox'} name={lot ? 'gift-recipient' : undefined} checked={selected.includes(party.id)}
                        disabled={busy || (!selected.includes(party.id) && (!eligible.has(party.id) || (!lot && selected.length >= recipientLimit)))}
                        onChange={() => toggleRecipient(party.id)} />
                      <span>{party.name}{party.username && <small className="muted-text"> @{party.username}</small>}
                        {!eligible.has(party.id) && <small className="gift-recipient-unavailable">{t.gifts.recipientUnavailable}</small>}
                      </span>
                    </label>)}
                    {!visibleRecipients?.length && <span className="muted-text">{t.common.nobodyFound}</span>}
                  </div>
                </fieldset> : <p className="gift-review-recipient"><span className="muted-text">{t.gifts.recipient}</span> <strong>{names}</strong></p>
              ) : !review && <GiftTarget recipient={recipient} onChange={setRecipient} me={me} disabled={busy} />}
              {unavailable && <div className="gift-stack">
                <p className="gift-error" role="status">{chat?.group ? t.gifts.updateRecipients : t.gifts.recipientUnavailable}</p>
                {chat?.group && <button type="button" className="btn text" disabled={busy}
                  onClick={() => setSelected(ids => ids.filter(id => eligible.has(id)))}>{t.gifts.removeUnavailableRecipients}</button>}
              </div>}
              {!review && (item || chat) && (
                <>
                  <label className="field"><span>{t.gifts.greeting}</span>
                    <textarea rows={2} maxLength={500} value={greeting} disabled={busy} onChange={e => setGreeting(e.target.value)} />
                  </label>
                  <label className="gift-check"><input type="checkbox" checked={anonymous} disabled={busy} onChange={e => setAnonymous(e.target.checked)} />
                    {t.gifts.anonymous}</label>
                  {item?.upgradePrice != null && (
                    <label className="gift-check"><input type="checkbox" checked={prepay} disabled={busy || (prepay && !canSkipUpgrade)} onChange={e => setPrepay(e.target.checked)} />
                      {chat ? t.gifts.instantUpgrade(item.upgradePrice) : t.gifts.prepay(item.upgradePrice)}</label>
                  )}
                </>
              )}
              {review && <p className="gift-review-recipient"><span className="muted-text">{t.gifts.recipient}</span> <strong>{recipient?.name}</strong></p>}
              <dl className="gift-spec">
                <div><dt>{t.gifts.price}</dt><dd>{t.gifts.coins(price)}{recipients.length > 1 && ` × ${recipients.length}`}</dd></div>
                {prepaid > 0 && <div><dt>{chat ? t.gifts.upgrade : t.gifts.prepayment}</dt><dd>{t.gifts.coins(prepaid * recipients.length)}</dd></div>}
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
