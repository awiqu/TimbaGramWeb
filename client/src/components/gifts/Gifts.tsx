import {
  GIFT_PAGE_SIZE, GIFT_TRAIT_KINDS,
  type ChatDTO, type GiftCatalogItem, type GiftListingDTO, type GiftMessageDTO, type GiftOwner, type GiftParty,
  type GiftPreferences, type GiftShowcaseDTO, type OwnedGiftDTO, type PublicGiftDTO,
} from '@timba/shared';
import { Coins, Gift as GiftIcon, LayoutGrid, Paperclip, Pin, Store } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  type GiftInput, type GiftScreen, openGifts, refreshGifts, sendGiftCommand, useGiftCatalog,
  useGiftEntry, useGiftResource, useGiftScreen, useGiftShowcase,
} from '../../lib/gifts';
import { fullName } from '../../lib/format';
import { createRequestId } from '../../lib/requestId';
import { loadBank, useStore } from '../../store';
import { t } from '../../strings';
import { Avatar, Modal, Spinner } from '../ui';
import { GiftArt, GiftFacts, GiftHero, GiftPrice, GiftTile } from './GiftArt';
import { GiftInventory } from './GiftInventory';
import { type CheckoutItem, GiftPurchase, giftError } from './GiftPurchase';
import './gifts.css';

export function GiftEntry({ owner, preview = false }: { owner: GiftOwner; preview?: boolean }) {
  const me = useStore(s => s.me?.id);
  const { data } = useGiftEntry(owner, me);
  const { data: shelf } = useGiftShowcase(preview && data?.hasVisible ? owner : undefined, me, '?preview=1');
  const [selected, setSelected] = useState<PublicGiftDTO>();
  if (!data || (!data.mine && !data.canSend && !data.hasVisible)) return null;
  const visible = shelf?.items ?? [];
  return (
    <section className={preview ? 'profile-gifts' : undefined} aria-label={t.gifts.title}>
      <div className="gift-entry">
        <button className="btn" onClick={() => openGifts({ tab: 'showcase', owner })}>
          <GiftIcon size={18} /> {t.gifts.title}
        </button>
        {data.canSend && (!data.mine || owner.type === 'channel') && (
          <button className={`btn${data.mine ? '' : ' primary'}`} onClick={() => openGifts({ tab: 'catalog', owner })}>{t.gifts.send}</button>
        )}
      </div>
      {!!visible.length && <div className="gift-grid">
        {visible.map(gift => <GiftTile key={gift.id} gift={gift} onClick={() => shelf?.mine
          ? openGifts({ tab: 'inventory', id: gift.id }) : setSelected(gift)} />)}
      </div>}
      {selected && <PublicGiftDialog gift={selected} close={() => setSelected(undefined)} />}
    </section>
  );
}

export function GiftChatButton({ owner }: { owner?: GiftOwner }) {
  const me = useStore(s => s.me?.id);
  const { data } = useGiftEntry(owner, me);
  if (!data?.canSend || data.mine) return null;
  return (
    <button className="icon-btn" aria-label={t.gifts.send} title={t.gifts.send}
      onClick={() => openGifts({ tab: 'catalog', owner })}>
      <GiftIcon size={21} />
    </button>
  );
}

export function ChannelGiftAttachment({ chat }: { chat: ChatDTO }) {
  const viewer = useStore(s => s.me?.id);
  const { data } = useGiftEntry({ type: 'channel', id: chat.id }, viewer);
  const [open, setOpen] = useState(false);
  if (!data?.canSend) return null;
  return <>
    <button className="icon-btn channel-gift-attachment" aria-label={t.gifts.send} onClick={() => setOpen(true)}><Paperclip size={21} /></button>
    {open && <Modal title={t.gifts.title} wide className="gift-dialog" onClose={() => setOpen(false)}>
      <ChatGiftShop chat={chat} close={() => setOpen(false)} />
    </Modal>}
  </>;
}

export function GiftMessageCard({ gift, sentAt, disabled = false }: { gift: GiftMessageDTO; sentAt: number; disabled?: boolean }) {
  const viewer = useStore(s => s.me?.id);
  const collective = gift.card.number !== null;
  const purchased = gift.purchasedByViewer || gift.debited !== undefined;
  const recipientIsViewer = gift.recipient.type === 'user' && gift.recipient.id === viewer;
  return (
    <article className={`gift-message-card${collective ? ' collectible' : ''}`}>
      <div className="gift-message-caption">{purchased
        ? gift.debited !== undefined && !collective ? t.gifts.boughtFor(gift.debited) : t.gifts.boughtCard
        : gift.kind === 'transfer' ? t.gifts.transferred : t.gifts.receivedCard}
      </div>
      <div className="gift-message-content">
        <GiftArt gift={gift.card} />
        <strong>{gift.card.title}{collective && ` #${gift.card.number}`}</strong>
        {!purchased && !collective && gift.purchasePrice !== undefined && <small>{t.gifts.price} <b>{t.gifts.coins(gift.purchasePrice)}</b></small>}
        {purchased && !recipientIsViewer && <small>{t.gifts.recipient} <b>{gift.recipient.name}</b></small>}
        <GiftFacts traits={gift.card.traits} trailing={gift.card.estimatedValue === undefined ? [] : [[t.gifts.estimatedValue, t.gifts.coins(gift.card.estimatedValue)]]} />
        {gift.greeting && <p className="gift-greeting">{gift.greeting}</p>}
        <button className="btn" disabled={disabled}
          onClick={e => { e.stopPropagation(); openGifts({ tab: 'inventory', id: gift.card.id, fallback: gift, sentAt }); }}>
          {gift.destroyed ? t.gifts.exchangedLabel : t.gifts.open}
        </button>
      </div>
    </article>
  );
}

export function ChatGiftShop({ chat, close }: { chat: ChatDTO; close: () => void }) {
  const viewer = useStore(s => s.me);
  const balance = useStore(s => s.bank?.balance);
  const [market, setMarket] = useState(false);
  const [checkout, setCheckout] = useState<CheckoutItem>();
  const catalog = useGiftCatalog(viewer?.id);
  const recipients = useGiftResource<GiftParty[]>(viewer ? `/api/gifts/chat/${chat.id}/recipients` : null, viewer?.id);
  useEffect(() => { void loadBank(); }, []);
  if (!viewer) return null;
  const self: GiftParty = { id: viewer.id, type: 'user', name: fullName(viewer), username: viewer.username };
  const group = chat.type === 'group';
  const recipient = group ? undefined : recipients.data?.[0];
  const enabled = !!catalog.data?.enabled && !!recipients.data?.length;
  return <div className="gift-stack chat-gift-shop">
    <header className="chat-gift-hero">
      {balance !== undefined && <small className="chat-gift-balance">{t.gifts.balance} <strong>{balance === -1 ? '∞ ТК' : t.gifts.coins(balance)}</strong></small>}
      {recipient ? <Avatar id={recipient.id} name={recipient.name} fileId={chat.type === 'channel' ? chat.avatarFileId : chat.peer?.avatarFileId} size={62} />
        : <span className="chat-gift-icon"><GiftIcon size={30} /></span>}
      <h3>{recipient?.id === viewer.id && recipient.type === 'user' ? t.gifts.buyTitle : t.gifts.send}</h3>
      {recipient && <p>{recipient.name}</p>}
      {group && <p>{t.gifts.groupHint}</p>}
    </header>
    <nav className="gift-tabs chat-gift-tabs" aria-label={t.gifts.title}>
      <button className={`btn ${!market ? 'primary' : 'text'}`} aria-pressed={!market} onClick={() => setMarket(false)}>{t.gifts.all}</button>
      <button className={`btn ${market ? 'primary' : 'text'}`} aria-pressed={market} onClick={() => setMarket(true)}>{t.gifts.collectibles}</button>
    </nav>
    {recipients.error && <GiftLoadError error={recipients.error} reload={recipients.reload} />}
    {catalog.error && <GiftLoadError error={catalog.error} reload={catalog.reload} />}
    {(!recipients.data && !recipients.error || !catalog.data && !catalog.error) && <Spinner />}
    {catalog.data && !catalog.data.enabled && <p className="muted-text">{t.gifts.closed}</p>}
    {catalog.data?.enabled && recipients.data && !recipients.data.length && <p className="muted-text">{t.gifts.noChatRecipients}</p>}
    {market ? <GiftMarket me={self} enabled={enabled} pick={lot => setCheckout({ lot })} />
      : catalog.data && <GiftCatalogGrid items={catalog.data.items} enabled={enabled} forSelf={recipient?.id === viewer.id && recipient.type === 'user'}
          pick={item => setCheckout({ item })} />}
    {checkout && <GiftPurchase choice={checkout} target={recipient} me={self} chat={{ id: chat.id, recipients: recipients.data ?? [], group }}
      close={() => setCheckout(undefined)} closeAll={close} onStale={() => { setCheckout(undefined); refreshGifts(); }} />}
  </div>;
}

function GiftCatalogGrid({ items, enabled, forSelf, pick }: {
  items: GiftCatalogItem[]; enabled: boolean; forSelf: boolean; pick: (item: GiftCatalogItem) => void;
}) {
  if (!items.length) return <p className="muted-text">{t.gifts.noReleases}</p>;
  return <div className="gift-grid">
    {items.map(item => {
      const sold = item.remaining === 0 || item.buyerRemaining === 0;
      return <article className="gift-tile" key={item.release}>
        <GiftArt gift={item} />
        <strong>{item.title}</strong>
        <small>{item.supply === null ? t.gifts.ordinary : t.gifts.supply(item.remaining ?? 0, item.supply)}</small>
        {item.buyerRemaining !== null && <small>{t.gifts.buyerRemaining(item.buyerRemaining)}</small>}
        <button className="btn" type="button" disabled={!enabled || sold} onClick={() => pick(item)}>
          {sold ? t.gifts.sold : forSelf ? t.gifts.buySelf(item.price) : t.gifts.buy(item.price)}
        </button>
      </article>;
    })}
  </div>;
}

export function GiftsHost() {
  const open = useGiftScreen();
  const me = useStore(s => s.me);
  const previous = useRef(me?.id);
  useEffect(() => {
    if (previous.current !== me?.id) {
      previous.current = me?.id;
      openGifts(null);
    }
    return () => openGifts(null);
  }, [me?.id]);
  if (!open || !me) return null;
  const self: GiftParty = { id: me.id, type: 'user', name: fullName(me), username: me.username };
  return open.tab === 'inventory' ? (
    <GiftInventory key={open.id} id={open.id} fallback={open.fallback} sentAt={open.sentAt} me={self} close={() => openGifts(null)} />
  ) : (
    <GiftBrowser key={`${open.tab}-${open.owner?.type}-${open.owner?.id}`} initial={open} me={self} />
  );
}

function GiftBrowser({ initial, me }: { initial: Exclude<GiftScreen, { tab: 'inventory' }>; me: GiftParty }) {
  const [tab, setTab] = useState(initial.tab);
  const [checkout, setCheckout] = useState<{ choice: CheckoutItem; target: GiftParty }>();
  const [inventory, setInventory] = useState<string>();
  const [publicCard, setPublicCard] = useState<PublicGiftDTO>();
  const owner = initial.owner ?? me;
  const recipient = useGiftEntry(initial.owner, me.id).data?.owner;
  const catalog = useGiftCatalog(me.id);
  const balance = useStore(s => s.bank?.balance);
  useEffect(() => { void loadBank(); }, [me.id]);
  const close = () => openGifts(null);
  const pick = (choice: CheckoutItem) => {
    const target = choice.lot ? me : initial.owner ? recipient : me;
    if (target) setCheckout({ choice, target });
  };

  return (
    <>
      <Modal title={t.gifts.title} wide className="gift-dialog gift-browser" onClose={close}>
        <div className="gift-stack">
          <div className="gift-browser-heading">
            <div className="gift-browser-icon" aria-hidden="true">
              {tab === 'catalog' ? <GiftIcon /> : tab === 'market' ? <Store /> : <LayoutGrid />}
            </div>
            <h2>{tab === 'catalog' ? (recipient ? t.gifts.sendTitle : t.gifts.catalogTitle) : t.gifts[tab]}</h2>
            {tab === 'catalog' && recipient && <p>{t.gifts.recipient} <strong>{recipient.name}</strong></p>}
            {balance !== undefined && <div className="gift-balance">
              <span>{t.bank.balance}</span>
              {balance === -1 ? <span className="gift-price"><Coins size={15} aria-hidden="true" />{t.gifts.unlimitedBalance}</span> : <GiftPrice value={balance} />}
            </div>}
          </div>
          <nav className="gift-tabs" aria-label={t.gifts.title}>
            {(['catalog', 'market', 'showcase'] as const).map(value => (
              <button className={`btn ${tab === value ? 'primary' : 'text'}`} key={value} aria-pressed={tab === value}
                onClick={() => setTab(value)}>{t.gifts[value]}</button>
            ))}
          </nav>
          {tab === 'catalog' && (
            <>
              {catalog.error && <GiftLoadError error={catalog.error} reload={catalog.reload} />}
              {!catalog.data && !catalog.error && <Spinner />}
              {catalog.data && <>
                {!catalog.data.enabled && <p className="gift-notice">{t.gifts.closed}</p>}
                {!catalog.data.items.length && <p className="gift-notice">{t.gifts.noReleases}</p>}
                <div className="gift-grid">
                  {catalog.data.items.map(item => {
                    const sold = item.remaining === 0 || item.buyerRemaining === 0;
                    const forSelf = !initial.owner || (owner.type === 'user' && owner.id === me.id);
                    return (
                      <GiftTile key={item.release} gift={item} price={sold ? undefined : item.price}
                        label={sold ? t.gifts.sold : forSelf ? t.gifts.buySelf(item.price) : t.gifts.buy(item.price)}
                        disabled={!catalog.data?.enabled || sold || (!!initial.owner && !recipient)} onClick={() => pick({ item })}>
                        {sold && <small>{t.gifts.sold}</small>}
                        {!sold && item.supply !== null && <small>{t.gifts.supply(item.remaining ?? 0, item.supply)}</small>}
                        {item.buyerRemaining !== null && <small>{t.gifts.buyerRemaining(item.buyerRemaining)}</small>}
                      </GiftTile>
                    );
                  })}
                </div>
              </>}
            </>
          )}
          {tab === 'market' && <GiftMarket me={me} enabled={!!catalog.data?.enabled} pick={lot => pick({ lot })} />}
          {tab === 'showcase' && <Showcase owner={owner} me={me} open={(gift, mine) =>
            mine ? setInventory(gift.id) : setPublicCard(gift)} />}
        </div>
      </Modal>
      {checkout && (
        <GiftPurchase choice={checkout.choice} target={checkout.target} me={me} close={() => setCheckout(undefined)}
          closeAll={close} onStale={() => { setCheckout(undefined); refreshGifts(); }} />
      )}
      {inventory && <GiftInventory id={inventory} me={me} close={() => setInventory(undefined)} />}
      {publicCard && <PublicGiftDialog gift={publicCard} close={() => setPublicCard(undefined)} />}
    </>
  );
}

function PublicGiftFacts({ gift, linkOwner = false }: { gift: PublicGiftDTO; linkOwner?: boolean }) {
  const { owner, sender } = gift;
  const ownerLink = owner?.type === 'channel' ? `/c/${owner.id}` : owner?.username ? `/u/${owner.username}` : undefined;
  return <GiftFacts traits={gift.traits} rows={[
    ...(owner ? [[t.gifts.owner, linkOwner && ownerLink ? <a href={ownerLink}>{owner.name}</a> : owner.name] as const] : []),
    ...(sender ? [[t.gifts.sender, sender.name] as const] : []),
  ]} />;
}

function PublicGiftDialog({ gift, close }: { gift: PublicGiftDTO; close: () => void }) {
  return <Modal title={gift.title} onClose={close} className="gift-dialog gift-detail"
    footer={gift.number !== null ? <a className="btn primary" href={`/gift/${gift.id}`}>{t.gifts.openPublic}</a>
      : <button className="btn primary" onClick={close}>{t.common.close}</button>}>
    <GiftHero gift={gift} />
    <div className="gift-detail-content"><PublicGiftFacts gift={gift} /></div>
  </Modal>;
}

function GiftLoadError({ error, reload }: { error: unknown; reload: () => void }) {
  return <div className="gift-stack"><p className="gift-error" role="alert">{giftError(error)}</p>
    <button className="btn" onClick={reload}>{t.gifts.retry}</button></div>;
}

function GiftPages({ offset, more, setOffset }: { offset: number; more: boolean; setOffset: (offset: number) => void }) {
  if (!offset && !more) return null;
  return <div className="gift-actions">
    <button className="btn" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - GIFT_PAGE_SIZE))}>{t.common.back}</button>
    <button className="btn" disabled={!more} onClick={() => setOffset(offset + GIFT_PAGE_SIZE)}>{t.gifts.next}</button>
  </div>;
}

function GiftMarket({ me, enabled, pick }: { me: GiftParty; enabled: boolean; pick: (lot: GiftListingDTO) => void }) {
  const listId = useId();
  const [filters, setFilters] = useState({ release: '', model: '', background: '', pattern: '', sort: 'recent' });
  const [applied, setApplied] = useState(filters);
  const [offset, setOffset] = useState(0);
  const query = new URLSearchParams({ offset: String(offset) });
  for (const [key, value] of Object.entries(applied)) if (value.trim()) query.set(key, value.trim());
  const { data, error, reload } = useGiftResource<{ items: GiftListingDTO[]; hasMore: boolean }>(`/api/gifts/market?${query}`, me.id);
  const { data: catalog } = useGiftCatalog(me.id);
  const releases = new Map(catalog?.items.map(item => [item.release, item.title]));
  for (const lot of data?.items ?? []) releases.set(lot.card.release, lot.card.title);

  return (
    <>
      <form className="gift-filters" onSubmit={e => { e.preventDefault(); setOffset(0); setApplied({ ...filters }); }}>
        <label className="field"><span>{t.gifts.release}</span>
          <input aria-label={t.gifts.release} list={`${listId}-releases`} maxLength={48} value={filters.release}
            onChange={e => setFilters({ ...filters, release: e.target.value })} />
          <datalist id={`${listId}-releases`}>{[...releases].map(([key, title]) => <option key={key} value={key}>{title}</option>)}</datalist>
        </label>
        {GIFT_TRAIT_KINDS.map(kind => <label className="field" key={kind}><span>{t.gifts[kind]}</span>
          <input aria-label={t.gifts[kind]} maxLength={60} list={`${listId}-${kind}`} value={filters[kind]} onChange={e => setFilters({ ...filters, [kind]: e.target.value })} />
          <datalist id={`${listId}-${kind}`}>{[...new Set([
            ...(catalog?.items.flatMap(item => item.traits?.[kind].map(trait => trait.name) ?? []) ?? []),
            ...(data?.items.flatMap(lot => lot.card.traits ? [lot.card.traits[kind].name] : []) ?? []),
          ])].map(name => <option key={name} value={name} />)}</datalist>
        </label>)}
        <label className="field"><span>{t.gifts.order}</span><select aria-label={t.gifts.order} value={filters.sort}
          onChange={e => setFilters({ ...filters, sort: e.target.value })}>
          <option value="recent">{t.gifts.recent}</option><option value="price">{t.gifts.price}</option><option value="number">{t.gifts.number}</option>
        </select></label>
        <button className="btn" type="submit">{t.gifts.filter}</button>
      </form>
      {!enabled && <p className="gift-notice">{t.gifts.closed}</p>}
      {error && <GiftLoadError error={error} reload={reload} />}
      {!data && !error && <Spinner />}
      {data && <>
        {!data.items.length && <p className="gift-notice">{t.gifts.noLots}</p>}
        <div className="gift-grid">
          {data.items.map(lot => (
            <GiftTile key={lot.id} gift={lot.card} label={t.gifts.buy(lot.price)} price={lot.price}
              disabled={!enabled} onClick={() => pick(lot)} />
          ))}
        </div>
        <GiftPages offset={offset} more={data.hasMore} setOffset={setOffset} />
      </>}
    </>
  );
}

function Showcase({ owner, me, open }: {
  owner: GiftOwner; me: GiftParty; open: (gift: PublicGiftDTO, mine: boolean) => void;
}) {
  const [offset, setOffset] = useState(0);
  const [collection, setCollection] = useState('');
  const params = new URLSearchParams({ offset: String(offset) });
  if (collection) params.set('collection', collection);
  const { data, error, reload } = useGiftShowcase(owner, me.id, `?${params}`);
  const [settings, setSettings] = useState(false);
  return (
    <>
      {error && <GiftLoadError error={error} reload={reload} />}
      {!data && !error && <Spinner />}
      {data && <>
        <div className="gift-actions">
          <strong>{data.owner.name}</strong>
          {data.mine && <button className="btn" onClick={() => setSettings(true)}>{t.gifts.showcaseSettings}</button>}
          {!!data.collections.length && <select aria-label={t.gifts.collections} value={collection}
            onChange={e => { setOffset(0); setCollection(e.target.value); }}>
            <option value="">{t.gifts.allGifts}</option>
            {data.collections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>}
        </div>
        {!data.items.length && <p className="gift-notice">{t.gifts.noGifts}</p>}
        <div className="gift-grid">
          {data.items.map(gift => {
            const owned = data.mine ? gift as OwnedGiftDTO : undefined;
            return <GiftTile gift={gift} key={gift.id} onClick={() => open(gift, data.mine)}>
              {owned?.pinned && <small><Pin size={13} /> {t.gifts.pinned}</small>}
              {owned && !owned.visible && <small>{t.gifts.hidden}</small>}
            </GiftTile>;
          })}
        </div>
        <GiftPages offset={offset} more={data.hasMore} setOffset={setOffset} />
      </>}
      {settings && data?.preferences && (
        <ShowcaseSettings data={data} owner={owner} viewer={me.id} close={() => setSettings(false)}
          afterRemove={id => { if (id === collection) { setCollection(''); setOffset(0); } }} />
      )}
    </>
  );
}

function ShowcaseSettings({ data, owner, viewer, close, afterRemove }: {
  data: GiftShowcaseDTO; owner: GiftOwner; viewer: number; close: () => void; afterRemove: (id: string) => void;
}) {
  const [preferences, setPreferences] = useState<GiftPreferences>(data.preferences!);
  const [collection, setCollection] = useState('');
  const [name, setName] = useState('');
  const [draftId, setDraftId] = useState(createRequestId);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function run(command: GiftInput) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await sendGiftCommand(viewer, command);
      if (command.action === 'preferences') close();
      else {
        if (command.action === 'removeCollection') afterRemove(command.collection);
        setCollection('');
        setName('');
        setDraftId(createRequestId());
      }
    } catch (e) { setError(giftError(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  const options = owner.type === 'channel' ? ['autoShow', 'channel'] as const : ['autoShow', 'ordinary', 'limited', 'collectible'] as const;
  return <Modal title={t.gifts.showcaseSettings} onClose={close} dismissible={!busy} className="gift-dialog"
    footer={<button className="btn primary" disabled={busy}
      onClick={() => void run({ action: 'preferences', owner, preferences })}>{t.gifts.save}</button>}>
    <div className="gift-stack">
      {options.map(key => <label key={key} className="gift-check">
        <input type="checkbox" checked={preferences[key]} onChange={e => setPreferences({ ...preferences, [key]: e.target.checked })} disabled={busy} />
        {t.gifts.preference[key]}
      </label>)}
      <label className="field"><span>{t.gifts.collections}</span>
        <select value={collection} onChange={e => {
          setCollection(e.target.value);
          setName(data.collections.find(item => item.id === e.target.value)?.name ?? '');
        }}>
          <option value="">{t.gifts.newCollection}</option>
          {data.collections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label className="field"><span>{t.gifts.collectionName}</span><input value={name} maxLength={60} onChange={e => setName(e.target.value)} /></label>
      <div className="gift-actions">
        <button className="btn" disabled={busy || !name.trim()} onClick={() => void run({
          action: 'collection', owner, collection: collection || draftId, name,
        })}>{collection ? t.gifts.rename : t.gifts.create}</button>
        {collection && <button className="btn danger-outline" disabled={busy}
          onClick={() => void run({ action: 'removeCollection', owner, collection })}>{t.gifts.removeCollection}</button>}
      </div>
      {error && <p className="gift-error" role="alert">{error}</p>}
    </div>
  </Modal>;
}

export function PublicGiftPage({ id }: { id: string }) {
  const me = useStore(s => s.me?.id);
  const navigate = useNavigate();
  const { data: gift, error, reload } = useGiftResource<PublicGiftDTO>(`/api/gifts/public/${encodeURIComponent(id)}`, me);
  return <main className="gift-public-page">
    <article className="gift-public">
      {gift && <GiftHero gift={gift} heading="h1" />}
      <div className="gift-detail-content gift-stack">
        {error && <GiftLoadError error={error} reload={reload} />}
        {!gift && !error && <Spinner />}
        {gift && <PublicGiftFacts gift={gift} linkOwner />}
        <button className="btn primary" onClick={() => navigate('/')}>{t.gifts.openTimba}</button>
      </div>
    </article>
  </main>;
}
