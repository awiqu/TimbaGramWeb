import { GIFT_MAX_PRICE, type GiftMessageDTO, type GiftParty, type OwnedGiftDTO } from '@timba/shared';
import { useRef, useState } from 'react';
import { copyText } from '../../lib/clipboard';
import { type GiftInput, sendGiftCommand, useGiftCatalog, useGiftResource, useGiftShowcase } from '../../lib/gifts';
import { loadBank, toast, useStore } from '../../store';
import { t } from '../../strings';
import { TopUpModal } from '../PupsoBank';
import { Modal, Spinner } from '../ui';
import { GiftArt, GiftTraits } from './GiftArt';
import { giftError, GiftTarget } from './GiftPurchase';
import { ApiError } from '../../lib/api';

type Task = 'upgrade' | 'exchange' | 'transfer' | 'list' | 'unlist';

export function GiftInventory({ id, fallback, me, close }: {
  id: string; fallback?: GiftMessageDTO; me: GiftParty; close: () => void;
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
  const [task, setTask] = useState<Task>();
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
  function confirm() {
    if (!gift) return;
    switch (task) {
      case 'upgrade': if (gift.upgradePrice !== null) void run({ action: task, gift: id, price: gift.upgradePrice }); break;
      case 'exchange': void run({ action: task, gift: id }); break;
      case 'transfer': if (target) void run({ action: task, gift: id, recipient: { type: target.type, id: target.id } }); break;
      case 'list': if (validPrice) void run({ action: task, gift: id, price: amount, expectedRevision: gift.listing?.revision ?? null }); break;
      case 'unlist': if (gift.listing) void run({ action: task, gift: id, expectedRevision: gift.listing.revision }); break;
    }
  }

  const canTrade = !!catalog.data?.enabled;
  return (
    <>
      <Modal title={card ? `${card.title}${card.number !== null ? ` #${card.number}` : ''}` : t.gifts.title}
        className="gift-dialog" onClose={close} dismissible={!busy} footer={task ? (
          <>
            <button className="btn text" disabled={busy} onClick={() => { setTask(undefined); setError(''); }}>{t.common.back}</button>
            <button className="btn primary" disabled={busy || !gift || (task === 'transfer' && !target) || (task === 'list' && !validPrice)}
              onClick={confirm}>{t.gifts.confirm}</button>
          </>
        ) : undefined}>
        <div className="gift-stack">
          {card && <><GiftArt gift={card} large /><GiftTraits gift={card} /></>}
          {!card && !resource.error && <Spinner />}
          {!card && resource.error && <div className="gift-stack"><p role="alert">{giftError(resource.error)}</p>
            <button className="btn" onClick={resource.reload}>{t.gifts.retry}</button></div>}
          {fallback && <div className="gift-private">
            <p className="muted-text">{t.gifts.recipient} <strong>{fallback.recipient.name}</strong></p>
            {fallback.greeting && <p className="gift-greeting">{fallback.greeting}</p>}
            {fallback.debited !== undefined && <p className="muted-text">{t.gifts.debited} <strong>{t.gifts.coins(fallback.debited)}</strong></p>}
            {fallback.destroyed && <p className="muted-text">{t.gifts.exchangedLabel}</p>}
          </div>}
          {sender && <p className="muted-text">{t.gifts.sender} <strong>{sender.name}</strong></p>}
          {!fallback && gift?.greeting && <p className="gift-greeting">{gift.greeting}</p>}
          {task && gift && (
            <div className="gift-stack gift-task">
              {task === 'upgrade' && <p>{t.gifts.upgradeReview(gift.upgradePrice ?? 0)}</p>}
              {task === 'exchange' && <p>{t.gifts.exchangeReview(gift.exchangeValue ?? 0)}</p>}
              {task === 'transfer' && <GiftTarget recipient={target} onChange={setTarget} me={me} disabled={busy} />}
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
          {!task && card?.number != null && <button className="btn" onClick={async () =>
            toast(await copyText(`${window.location.origin}/gift/${id}`) ? t.gifts.linkCopied : t.common.copyFailed)}>
            {t.gifts.copyLink}</button>}
          {!task && gift && <>
            <div className="gift-actions">
              <button className="btn" disabled={busy} onClick={() => void run({
                action: 'display', gift: id, visible: !gift.visible, pinned: false,
              })}>{gift.visible ? t.gifts.hide : t.gifts.show}</button>
              {gift.visible && <button className="btn" disabled={busy} onClick={() => void run({
                action: 'display', gift: id, visible: true, pinned: !gift.pinned,
              })}>{gift.pinned ? t.gifts.unpin : t.gifts.pin}</button>}
              {canTrade && gift.upgradePrice !== null && <button className="btn primary" disabled={busy} onClick={() => start('upgrade')}>{t.gifts.upgrade}</button>}
              {canTrade && gift.exchangeValue !== null && <button className="btn" disabled={busy} onClick={() => start('exchange')}>{t.gifts.exchange}</button>}
              {canTrade && gift.number !== null && <>
                {!gift.listing && <button className="btn" disabled={busy} onClick={() => start('transfer')}>{t.gifts.transfer}</button>}
                <button className="btn" disabled={busy} onClick={() => start('list')}>{gift.listing ? t.gifts.reprice : t.gifts.sell}</button>
              </>}
              {gift.listing && <button className="btn" disabled={busy} onClick={() => start('unlist')}>{t.gifts.unlist}</button>}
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
          {error && <p className="gift-error" role="alert">{error}</p>}
        </div>
      </Modal>
      {topup > 0 && <TopUpModal initialAmount={topup} onClose={() => { setTopup(0); void loadBank(); }} />}
    </>
  );
}
