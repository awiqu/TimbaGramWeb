import { GIFT_MAX_PRICE, type GiftMessageDTO, type GiftParty, type OwnedGiftDTO } from '@timba/shared';
import { ArrowLeftRight, CircleDollarSign, Gem, Pin, PinOff, Tag } from 'lucide-react';
import { useRef, useState } from 'react';
import { copyText } from '../../lib/clipboard';
import { fullDateTime } from '../../lib/format';
import { type GiftInput, sendGiftCommand, useGiftCatalog, useGiftResource, useGiftShowcase } from '../../lib/gifts';
import { loadBank, toast, useStore } from '../../store';
import { t } from '../../strings';
import { TopUpModal } from '../PupsoBank';
import { Modal, Spinner } from '../ui';
import { type GiftFact, GiftFacts, GiftHero } from './GiftArt';
import { giftError, GiftTarget } from './GiftPurchase';
import { ApiError } from '../../lib/api';

type Task = 'upgrade' | 'exchange' | 'transfer' | 'list' | 'unlist';

export function GiftInventory({ id, fallback, sentAt, me, close, transferTo }: {
  id: string; fallback?: GiftMessageDTO; sentAt?: number; me: GiftParty; close: () => void; transferTo?: GiftParty;
}) {
  const resource = useGiftResource<OwnedGiftDTO>(`/api/gifts/inventory/${id}`, me.id);
  const gift = resource.data;
  const card = gift ?? fallback?.card;
  const sender = fallback ? fallback.sender : gift?.sender;
  const catalog = useGiftCatalog(me.id);
  const owner = gift?.owner;
  const { data: showcase } = useGiftShowcase(owner, me.id);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState<Task | undefined>(transferTo ? 'transfer' : undefined);
  const [target, setTarget] = useState<GiftParty>();
  const [price, setPrice] = useState('');
  const [topup, setTopup] = useState(0);
  const bank = useStore(s => s.bank);
  const lock = useRef(false);

  async function run(command: GiftInput) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const receipt = await sendGiftCommand(me.id, command);
      if (receipt.debited !== undefined || receipt.credited !== undefined) void loadBank();
      setTask(undefined);
      if (command.action === 'exchange' || command.action === 'transfer') {
        close();
        toast(command.action === 'exchange' ? t.gifts.exchanged(receipt.credited ?? 0) : t.gifts.transferred);
      }
    } catch (e) {
      setError(giftError(e));
      if (e instanceof ApiError && e.code === 'insufficient_funds' && command.action === 'upgrade') {
        const details = e.data as { shortfall?: number } | null;
        setTopup(details?.shortfall ?? Math.max(1, command.price - (bank?.balance ?? 0)));
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function start(next: Task) {
    setPrice(gift?.listing?.price.toString() ?? '');
    setTarget(undefined);
    setError('');
    setTask(next);
  }

  const amount = Number(price);
  const validPrice = /^\d+$/.test(price) && Number.isSafeInteger(amount) && amount >= 1 && amount <= GIFT_MAX_PRICE;
  const canTrade = !!catalog.data?.enabled;
  const canTransfer = !!gift && canTrade && gift.number !== null && !gift.listing;
  const recipient = transferTo ?? target;
  function confirm() {
    if (!gift) return;
    switch (task) {
      case 'upgrade': if (gift.upgradePrice !== null) void run({ action: task, gift: id, price: gift.upgradePrice }); break;
      case 'exchange': void run({ action: task, gift: id }); break;
      case 'transfer': if (canTransfer && recipient) void run({ action: task, gift: id, recipient: { type: recipient.type, id: recipient.id } }); break;
      case 'list': if (validPrice) void run({ action: task, gift: id, price: amount, expectedRevision: gift.listing?.revision ?? null }); break;
      case 'unlist': if (gift.listing) void run({ action: task, gift: id, expectedRevision: gift.listing.revision }); break;
    }
  }

  const rows: GiftFact[] = [];
  if (owner) rows.push([t.gifts.owner, owner.name]);
  if (sender) rows.push([t.gifts.sender, sender.name]);
  if (fallback && (!owner || owner.id !== fallback.recipient.id || owner.type !== fallback.recipient.type)) {
    rows.push([t.gifts.recipient, fallback.recipient.name]);
  }
  if (sentAt !== undefined) rows.push([t.gifts.sentAt, fullDateTime(sentAt)]);
  if (card?.number === null && fallback?.debited !== undefined) rows.push([t.gifts.debited, t.gifts.coins(fallback.debited)]);
  else if (card?.number === null && fallback?.purchasePrice !== undefined) rows.push([t.gifts.price, t.gifts.coins(fallback.purchasePrice)]);
  if (card?.estimatedValue !== undefined) rows.push([t.gifts.estimatedValue, t.gifts.coins(card.estimatedValue)]);
  const greeting = fallback ? fallback.greeting : gift?.greeting;
  const actions = !task && gift && <div className="gift-hero-actions">
    {canTrade && gift.upgradePrice !== null && <button className="btn" disabled={busy} onClick={() => start('upgrade')}><Gem size={19} />{t.gifts.upgrade}</button>}
    {canTrade && gift.exchangeValue !== null && <button className="btn" disabled={busy} onClick={() => start('exchange')}><CircleDollarSign size={19} />{t.gifts.exchange}</button>}
    {canTrade && gift.number !== null && <>
      {!gift.listing && <button className="btn" disabled={busy} onClick={() => start('transfer')}><ArrowLeftRight size={19} />{t.gifts.transfer}</button>}
      <button className="btn" disabled={busy} onClick={() => start('list')}><Tag size={19} />{gift.listing ? t.gifts.reprice : t.gifts.sell}</button>
    </>}
    {gift.listing && <button className="btn" disabled={busy} onClick={() => start('unlist')}>{t.gifts.unlist}</button>}
  </div>;
  return (
    <>
      <Modal title={card ? `${card.title}${card.number !== null ? ` #${card.number}` : ''}` : t.gifts.title}
        className={`gift-dialog${card ? ' gift-detail' : ''}`} onClose={close} dismissible={!busy} footer={task ? (
          <>
            <button className="btn text" disabled={busy} onClick={() => {
              if (transferTo) close();
              else { setTask(undefined); setError(''); }
            }}>{t.common.back}</button>
            <button className="btn primary" disabled={busy || !gift || (task === 'transfer' && (!recipient || !canTransfer)) || (task === 'list' && !validPrice)}
              onClick={confirm}>{t.gifts.confirm}</button>
          </>
        ) : <button className="btn primary" disabled={busy} onClick={close}>{t.common.done}</button>}>
        {card && <GiftHero gift={card}>{actions}</GiftHero>}
        <div className={`gift-stack${card ? ' gift-detail-content' : ''}`}>
          {!card && !resource.error && <Spinner />}
          {!card && resource.error && <div className="gift-stack"><p role="alert">{giftError(resource.error)}</p>
            <button className="btn" onClick={resource.reload}>{t.gifts.retry}</button></div>}
          {!task && <>
            {greeting && <p className="gift-greeting">{greeting}</p>}
            {fallback?.destroyed && <p className="gift-notice">{fallback.removedByAdmin ? t.gifts.removedLabel : t.gifts.exchangedLabel}</p>}
            <GiftFacts traits={card?.traits} rows={rows}
              trailing={canTrade && gift?.exchangeValue != null ? [[t.gifts.exchangeValue, t.gifts.coins(gift.exchangeValue)]] : []} />
          </>}
          {task && gift && (
            <div className="gift-stack gift-task">
              {task === 'upgrade' && <p>{t.gifts.upgradeReview(gift.upgradePrice ?? 0)}</p>}
              {task === 'exchange' && <p>{t.gifts.exchangeReview(gift.exchangeValue ?? 0)}</p>}
              {task === 'transfer' && (transferTo ? (
                <p>{t.gifts.transferTo(transferTo.username ? `@${transferTo.username}` : transferTo.name)}</p>
              ) : <GiftTarget recipient={target} onChange={setTarget} me={me} allowSelf={owner?.type === 'channel'} kind="collectible" disabled={busy} />)}
              {task === 'transfer' && catalog.data && !canTransfer && <p role="status">{t.gifts.transferUnavailable}</p>}
              {task === 'transfer' && catalog.error && <div className="gift-stack"><p role="alert">{giftError(catalog.error)}</p>
                <button className="btn" onClick={catalog.reload}>{t.gifts.retry}</button></div>}
              {task === 'list' && <>
                <label className="field"><span>{t.gifts.price}</span>
                  <input inputMode="numeric" value={price} onChange={e => setPrice(e.target.value)} disabled={busy} />
                </label>
                {validPrice && <dl className="gift-spec">
                  <div><dt>{t.gifts.fee}</dt><dd>{t.gifts.coins(Math.floor(amount / 20))}</dd></div>
                  <div><dt>{t.gifts.proceeds}</dt><dd>{t.gifts.coins(amount - Math.floor(amount / 20))}</dd></div>
                </dl>}
              </>}
              {task === 'unlist' && <p>{t.gifts.unlistReview}</p>}
            </div>
          )}
          {!task && gift && <>
            <div className="gift-visibility">
              <span>{gift.visible ? t.gifts.visibleStatus : t.gifts.hiddenStatus}</span>
              <button className="btn text" disabled={busy} onClick={() => void run({
                action: 'display', gift: id, visible: !gift.visible, pinned: false,
              })}>{gift.visible ? t.gifts.hide : t.gifts.show}</button>
            </div>
            <div className="gift-actions gift-inventory-tools">
              {gift.visible && <button className="btn" disabled={busy} onClick={() => void run({
                action: 'display', gift: id, visible: true, pinned: !gift.pinned,
              })}>{gift.pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}
                {gift.pinned ? t.gifts.unpin : t.gifts.pin}</button>}
              {gift.number !== null && <button className="btn" disabled={busy} onClick={async () =>
                toast(await copyText(`${window.location.origin}/gift/${id}`) ? t.gifts.linkCopied : t.common.copyFailed)}>
                {t.gifts.copyLink}</button>}
            </div>
            {gift.listing && <p className="muted-text">{t.gifts.listed(gift.listing.price)}</p>}
            {!!showcase?.collections.length && <fieldset className="gift-collections">
              <legend>{t.gifts.collections}</legend>
              {showcase.collections.map(coll => <label className="gift-check" key={coll.id}>
                <input type="checkbox" checked={gift.collectionIds.includes(coll.id)} disabled={busy}
                  onChange={e => void run({ action: 'collect', collection: coll.id, gift: id, included: e.target.checked })} />
                {coll.name}
              </label>)}
            </fieldset>}
          </>}
          {!task && !gift && card?.number != null && <button className="btn" onClick={async () =>
            toast(await copyText(`${window.location.origin}/gift/${id}`) ? t.gifts.linkCopied : t.common.copyFailed)}>
            {t.gifts.copyLink}</button>}
          {error && <p className="gift-error" role="alert">{error}</p>}
        </div>
      </Modal>
      {topup > 0 && <TopUpModal initialAmount={topup} onClose={() => { setTopup(0); void loadBank(); }} />}
    </>
  );
}
