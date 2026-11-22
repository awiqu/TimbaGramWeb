import {
  GIFT_MAX_PRICE, GIFT_PAGE_SIZE, GIFT_TRAIT_KINDS,
  type GiftAdminInventoryDTO, type GiftAdminInventoryItem, type GiftAdminInventoryOperation,
  type GiftAdminInventorySelection, type GiftAdminRelease, type GiftPreferences,
} from '@timba/shared';
import { useState } from 'react';
import { sendGiftAdminInventoryCommand, useGiftResource, type GiftAdminInventoryInput } from '../../lib/gifts';
import { createRequestId } from '../../lib/requestId';
import { toast, toastError } from '../../store';
import { t } from '../../strings';
import { Confirm, Modal, Spinner } from '../ui';
import { GiftArt } from './GiftArt';

type Run = (input: GiftAdminInventoryInput, done?: () => void) => Promise<void>;
const preferenceKeys: (keyof GiftPreferences)[] = ['autoShow', 'ordinary', 'limited', 'collectible'];
const batchKinds = ['transfer', 'delete', 'upgrade', 'show', 'hide', 'pin', 'unpin', 'unlist'] as const;

export function AdminGiftInventory({ userId, username, viewer, close }: {
  userId: number; username: string; viewer: number; close: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const [all, setAll] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [kind, setKind] = useState<GiftAdminInventoryOperation['kind']>('upgrade');
  const [recipient, setRecipient] = useState('');
  const [confirm, setConfirm] = useState<{ selection: GiftAdminInventorySelection; operation: GiftAdminInventoryOperation }>();
  const [editor, setEditor] = useState<GiftAdminInventoryItem>();
  const [grant, setGrant] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data, error, reload } = useGiftResource<GiftAdminInventoryDTO>(`/api/admin/users/${userId}/gifts?offset=${offset}`, viewer);
  const count = data?.count ?? 0;
  const n = all ? count : selected.length;

  const run: Run = async (command, done) => {
    setBusy(true);
    try {
      const result = await sendGiftAdminInventoryCommand(viewer, userId, command);
      if (command.action === 'inventoryBatch') {
        setAll(false);
        setSelected([]);
        setOffset(0);
      }
      if (command.action === 'inventoryGrant') setOffset(0);
      toast(result.affected === undefined ? t.gifts.admin.saved : t.gifts.admin.batchDone(result.affected, result.skipped ?? 0));
      done?.();
    } catch (e) {
      toastError(e);
      reload();
    } finally {
      setBusy(false);
    }
  };

  function page(next: number) {
    setSelected([]);
    setOffset(next);
  }

  return <>
    <Modal title={t.gifts.admin.inventory(username)} onClose={close} dismissible={!busy} wide className="gift-dialog">
      {error ? <div className="gift-stack">
        <p className="gift-error">{error.message}</p>
        <button className="btn" onClick={reload}>{t.gifts.retry}</button>
      </div> : !data ? <Spinner /> : <div className="gift-stack">
        <div className="gift-actions">
          <strong>{t.gifts.admin.inventoryCount(count)}</strong>
          <button className="btn" disabled={busy} onClick={() => setGrant(true)}>{t.gifts.admin.inventoryGrant}</button>
        </div>
        <details className="gift-editor">
          <summary>{t.gifts.showcaseSettings}</summary>
          <ShowcaseSettings key={JSON.stringify(data.preferences)} data={data} run={run} busy={busy} />
        </details>
        {count === 0 ? <p className="muted-text">{t.gifts.noGifts}</p> : <>
          <fieldset className="gift-task gift-stack" disabled={busy}>
            <legend>{t.gifts.admin.action}</legend>
            <div className="gift-actions">
              <label className="gift-check"><input type="checkbox" checked={all}
                onChange={e => { setAll(e.target.checked); setSelected([]); }} />{t.gifts.admin.selectAll}</label>
              <span className="muted-text">{t.gifts.admin.selected(n, count)}</span>
            </div>
            <div className="gift-actions">
              <select aria-label={t.gifts.admin.action} value={kind}
                onChange={e => setKind(e.target.value as GiftAdminInventoryOperation['kind'])}>
                {batchKinds.map(k => <option key={k} value={k}>{t.gifts.admin.actions[k]}</option>)}
              </select>
              {kind === 'transfer' && <input aria-label={t.gifts.username} placeholder={t.gifts.username} maxLength={48}
                value={recipient} onChange={e => setRecipient(e.target.value)} />}
              <button className="btn" disabled={!n || (kind === 'transfer' && !recipient.trim())} onClick={() => setConfirm({
                selection: all ? { all: true, count } : { ids: selected },
                operation: kind === 'transfer' ? { kind, username: recipient.trim() } : { kind },
              })}>{t.gifts.filter}</button>
            </div>
          </fieldset>
          <div className="gift-grid">
            {data.items.map(gift => (
              <article className="gift-tile" key={gift.id}>
                <label className="gift-check">
                  <input type="checkbox" disabled={all || busy} checked={all || selected.includes(gift.id)} onChange={e =>
                    setSelected(prev => e.target.checked ? [...prev, gift.id] : prev.filter(id => id !== gift.id))} />
                  <strong>{gift.title}{gift.number !== null && ` #${gift.number}`}</strong>
                </label>
                <GiftArt gift={gift} />
                {gift.pinned ? <small>{t.gifts.pinned}</small> : !gift.visible && <small>{t.gifts.hidden}</small>}
                {gift.listing && <small>{t.gifts.listed(gift.listing.price)}</small>}
                <button className="btn" disabled={busy} onClick={() => setEditor(gift)}>{t.gifts.admin.editGift}</button>
              </article>
            ))}
          </div>
          {(offset > 0 || offset + GIFT_PAGE_SIZE < count) && <div className="gift-actions">
            <button className="btn" disabled={!offset || busy} onClick={() => page(offset - GIFT_PAGE_SIZE)}>{t.common.back}</button>
            <button className="btn" disabled={offset + GIFT_PAGE_SIZE >= count || busy} onClick={() => page(offset + GIFT_PAGE_SIZE)}>{t.gifts.next}</button>
          </div>}
        </>}
      </div>}
    </Modal>
    {editor && data && <GiftEditor gift={editor} collections={data.collections} run={run} busy={busy} close={() => setEditor(undefined)} />}
    {grant && <GiftGrant viewer={viewer} run={run} busy={busy} close={() => setGrant(false)} />}
    {confirm && <Confirm title={t.gifts.admin.confirmBatch(t.gifts.admin.actions[confirm.operation.kind],
      'count' in confirm.selection ? confirm.selection.count : confirm.selection.ids.length)}
      text={confirm.operation.kind === 'transfer' ? t.gifts.admin.confirmTransfer(confirm.operation.username)
        : confirm.operation.kind === 'delete' ? t.gifts.admin.confirmDelete
        : confirm.operation.kind === 'upgrade' ? t.gifts.admin.confirmUpgrade : undefined}
      danger={confirm.operation.kind === 'delete'} confirmLabel={t.gifts.confirm} onClose={() => setConfirm(undefined)}
      onConfirm={() => void run({ action: 'inventoryBatch', ...confirm })} />}
  </>;
}

function ShowcaseSettings({ data, busy, run }: { data: GiftAdminInventoryDTO; busy: boolean; run: Run }) {
  const [preferences, setPreferences] = useState(data.preferences);
  const [collectionId, setCollectionId] = useState('');
  const [name, setName] = useState('');
  const [remove, setRemove] = useState(false);
  const reset = () => { setCollectionId(''); setName(''); };
  return <div className="gift-stack">
    {preferenceKeys.map(k => <label className="gift-check" key={k}>
      <input type="checkbox" checked={preferences[k]} disabled={busy}
        onChange={e => setPreferences({ ...preferences, [k]: e.target.checked })} />{t.gifts.preference[k]}
    </label>)}
    <div><button className="btn" disabled={busy || JSON.stringify(preferences) === JSON.stringify(data.preferences)}
      onClick={() => void run({ action: 'inventoryPreferences', preferences })}>{t.gifts.save}</button></div>
    <label className="field"><span>{t.gifts.collections}</span>
      <select value={collectionId} disabled={busy} onChange={e => {
        setCollectionId(e.target.value);
        setName(data.collections.find(c => c.id === e.target.value)?.name ?? '');
      }}>
        <option value="">{t.gifts.newCollection}</option>
        {data.collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
    <label className="field"><span>{t.gifts.collectionName}</span>
      <input value={name} maxLength={60} disabled={busy} onChange={e => setName(e.target.value)} />
    </label>
    <div className="gift-actions">
      <button className="btn" disabled={busy || !name.trim()} onClick={() =>
        void run({ action: 'inventoryCollection', collection: collectionId || createRequestId(), name: name.trim() }, reset)}>
        {collectionId ? t.gifts.rename : t.gifts.create}
      </button>
      {collectionId && <button className="btn danger" disabled={busy} onClick={() => setRemove(true)}>{t.gifts.removeCollection}</button>}
    </div>
    {remove && <Confirm title={t.gifts.removeCollection} text={name} danger confirmLabel={t.common.delete}
      onClose={() => setRemove(false)}
      onConfirm={() => void run({ action: 'inventoryCollection', collection: collectionId, name: null }, reset)} />}
  </div>;
}

function GiftEditor({ gift, collections, run, busy, close }: {
  gift: GiftAdminInventoryItem; collections: GiftAdminInventoryDTO['collections']; run: Run; busy: boolean; close: () => void;
}) {
  const [visible, setVisible] = useState(gift.visible);
  const [pinned, setPinned] = useState(gift.pinned);
  const [anonymous, setAnonymous] = useState(gift.anonymous);
  const [prepaid, setPrepaid] = useState(gift.prepaid);
  const [greeting, setGreeting] = useState(gift.greeting);
  const [collectionIds, setCollectionIds] = useState(gift.collectionIds);
  const [traits, setTraits] = useState(gift.traits);
  const [price, setPrice] = useState(gift.listing?.price.toString() ?? '');
  const priceValid = !gift.listing || (Number.isInteger(Number(price)) && Number(price) >= 1 && Number(price) <= GIFT_MAX_PRICE);
  return <Modal title={t.gifts.admin.editGift} onClose={close} dismissible={!busy} className="gift-dialog" footer={
    <button className="btn primary" disabled={busy || !priceValid} onClick={() => void run({
      action: 'inventoryEdit', gift: gift.id, visible, pinned, anonymous, prepaid, greeting, collectionIds,
      traits: traits && { model: traits.model.key, background: traits.background.key, pattern: traits.pattern.key },
      listing: gift.listing && { revision: gift.listing.revision, price: Number(price) },
    }, close)}>{t.gifts.save}</button>
  }>
    <div className="gift-stack">
      <GiftArt gift={{ ...gift, traits }} />
      <h3>{gift.title}{gift.number !== null && ` #${gift.number}`}</h3>
      <small className="muted-text">{t.gifts.admin.releaseVersion(gift.release, gift.version)} · {t.gifts.price} {t.gifts.coins(gift.terms.price)}</small>
      <small className="muted-text">{t.gifts.admin.acquiredAt} · {new Date(gift.boughtAt).toLocaleString(t.locale)}</small>
      {gift.sender && <small>{t.gifts.sender} · @{gift.sender.username}</small>}
      {traits && gift.terms.traits && GIFT_TRAIT_KINDS.map(kind => {
        const variants = gift.terms.traits![kind];
        return <label key={kind} className="field"><span>{t.gifts[kind]}</span>
          <select value={traits[kind].key} disabled={busy} onChange={e => {
            const variant = variants.find(v => v.key === e.target.value);
            if (variant) setTraits({ ...traits, [kind]: variant });
          }}>
            {variants.map(v => <option key={v.key} value={v.key}>{v.name} · {v.weight}%</option>)}
          </select>
        </label>;
      })}
      {([
        [t.gifts.show, visible, (value: boolean) => { setVisible(value); if (!value) setPinned(false); }, false],
        [t.gifts.pin, pinned, setPinned, !visible],
        [t.gifts.admin.hiddenSender, anonymous, setAnonymous, false],
        [t.gifts.prepayment, prepaid, setPrepaid, gift.number !== null || gift.terms.upgradePrice === null],
      ] as const).map(([label, checked, set, disabled]) => <label className="gift-check" key={label}>
        <input type="checkbox" checked={checked} disabled={disabled || busy} onChange={e => set(e.target.checked)} />{label}
      </label>)}
      <label className="field"><span>{t.gifts.greeting}</span>
        <textarea maxLength={500} value={greeting} disabled={busy} onChange={e => setGreeting(e.target.value)} />
      </label>
      {gift.listing && <label className="field"><span>{t.gifts.admin.lotPrice}</span>
        <input type="number" min={1} max={GIFT_MAX_PRICE} value={price} disabled={busy} onChange={e => setPrice(e.target.value)} />
      </label>}
      {collections.length > 0 && <fieldset className="gift-collections" disabled={busy}>
        <legend>{t.gifts.admin.itemCollection}</legend>
        {collections.map(c => <label className="gift-check" key={c.id}>
          <input type="checkbox" checked={collectionIds.includes(c.id)} onChange={e =>
            setCollectionIds(prev => e.target.checked ? [...prev, c.id] : prev.filter(id => id !== c.id))} />{c.name}
        </label>)}
      </fieldset>}
    </div>
  </Modal>;
}

function GiftGrant({ viewer, run, busy, close }: { viewer: number; run: Run; busy: boolean; close: () => void }) {
  const { data, error, reload } = useGiftResource<{ releases: GiftAdminRelease[] }>('/api/gifts/admin', viewer);
  const [releaseId, setReleaseId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [upgrade, setUpgrade] = useState(false);
  const release = data?.releases.find(r => r.release === releaseId);
  const max = Math.min(100, release?.remaining ?? 100);
  const valid = Number.isInteger(Number(quantity)) && Number(quantity) >= 1 && Number(quantity) <= max;
  return <Modal title={t.gifts.admin.inventoryGrant} onClose={close} dismissible={!busy} className="gift-dialog" footer={
    <button className="btn primary" disabled={!release || busy || !valid} onClick={() => release && void run({
      action: 'inventoryGrant', release: release.release, version: release.version, quantity: Number(quantity), upgrade,
    }, close)}>{t.gifts.admin.inventoryGrant}</button>
  }>
    {error ? <div className="gift-stack"><p className="gift-error">{error.message}</p>
      <button className="btn" onClick={reload}>{t.gifts.retry}</button></div> : !data ? <Spinner /> : <div className="gift-stack">
      <p className="muted-text">{t.gifts.admin.inventoryGrantHint}</p>
      <label className="field"><span>{t.gifts.release}</span>
        <select value={releaseId} disabled={busy} onChange={e => { setReleaseId(e.target.value); setUpgrade(false); }}>
          <option value="">—</option>
          {data.releases.map(r => <option key={r.release} value={r.release} disabled={r.remaining === 0}>{r.title}</option>)}
        </select>
      </label>
      {release?.supply !== null && release?.remaining != null && <small>{t.gifts.supply(release.remaining, release.supply!)}</small>}
      <label className="field"><span>{t.gifts.admin.quantity}</span>
        <input type="number" min={1} max={max} value={quantity} disabled={busy} onChange={e => setQuantity(e.target.value)} />
      </label>
      {!!release?.traits && <label className="gift-check">
        <input type="checkbox" checked={upgrade} disabled={busy} onChange={e => setUpgrade(e.target.checked)} />
        {t.gifts.admin.grantUpgraded}
      </label>}
    </div>}
  </Modal>;
}
