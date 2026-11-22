import {
  GIFT_MAX_CHAT_RECIPIENTS, type GiftCatalogItem, type GiftEntryDTO, type GiftKind, type GiftListingDTO,
  type GiftParty, type GiftReceipt, type GiftRecipient, type SearchResult, type UserDTO,
} from '@timba/shared';
import { ArrowRight, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, get } from '../../lib/api';
import { fullName } from '../../lib/format';
import { type GiftInput, giftKind, sendGiftCommand, useGiftResource } from '../../lib/gifts';
import { loadBank, useStore } from '../../store';
import { t } from '../../strings';
import { TopUpModal } from '../PupsoBank';
import { Avatar, Modal, Spinner } from '../ui';
import { GiftFacts, GiftHero } from './GiftArt';

export function giftError(error: unknown) {
  return error instanceof Error ? error.message : t.gifts.error;
}

type TargetOption = GiftParty & { avatarFileId?: string | null };

function userOption(user: UserDTO): TargetOption {
  return { type: 'user', id: user.id, name: fullName(user), username: user.username, avatarFileId: user.avatarFileId };
}

function matchesRecipient(party: GiftParty, query: string) {
  const search = query.trim().toLocaleLowerCase();
  const username = party.username?.toLocaleLowerCase() ?? '';
  return search.startsWith('@') ? username.includes(search.slice(1))
    : party.name.toLocaleLowerCase().includes(search) || username.includes(search);
}

async function searchRecipients(query: string): Promise<TargetOption[]> {
  const { users, groups } = await get<SearchResult>(`/api/search?q=${encodeURIComponent(query)}`);
  const found: TargetOption[] = users.filter(user => !user.isBot).map(userOption);
  for (const chat of groups) {
    if (chat.type === 'channel') found.push({ type: 'channel', id: chat.id, name: chat.title, username: chat.publicUsername, avatarFileId: chat.avatarFileId });
  }
  const username = query.toLowerCase().replace(/^@/, '');
  // The gift lookup also supports channels with a username that are visible only to their members.
  if (/^[a-z0-9_]{1,48}$/.test(username) && !found.some(party => party.username?.toLowerCase() === username)) {
    try {
      found.unshift(await get<GiftParty>(`/api/gifts/recipient?username=${encodeURIComponent(username)}`));
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
    }
  }
  return found;
}

export function GiftTarget({ recipient, onChange, me, disabled, kind, allowSelf = true, initiallyExpanded = !recipient }: {
  recipient?: GiftParty; onChange: (target?: GiftParty) => void; me: GiftParty; disabled?: boolean;
  kind: GiftKind; allowSelf?: boolean; initiallyExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const [input, setInput] = useState('');
  const [result, setResult] = useState<{ query: string; options?: TargetOption[]; error?: string }>();
  const [selectionError, setSelectionError] = useState('');
  const [selecting, setSelecting] = useState(false);
  const query = input.trim();
  const contacts = useGiftResource<UserDTO[]>(expanded ? '/api/contacts' : null, me.id);
  const currentSearch = result?.query === query ? result : undefined;
  const searching = !!query && !currentSearch;
  const isSelf = (party: GiftParty) => party.type === 'user' && party.id === me.id;
  const selected = (party: GiftParty) => party.type === recipient?.type && party.id === recipient.id;
  const options = new Map<string, TargetOption>();
  for (const party of [...(contacts.data ?? []).map(userOption).filter(party => matchesRecipient(party, query)), ...(currentSearch?.options ?? [])]) {
    if (!isSelf(party)) options.set(`${party.type}:${party.id}`, party);
  }

  useEffect(() => {
    if (!expanded || !query || query === '@') return;
    let active = true;
    const timer = setTimeout(() => {
      searchRecipients(query).then(
        options => { if (active) setResult({ query, options }); },
        error => { if (active) setResult({ query, error: giftError(error) }); },
      );
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [expanded, query, me.id]);

  async function choose(party: GiftParty) {
    setSelectionError('');
    setSelecting(true);
    onChange(undefined);
    try {
      const entry = await get<GiftEntryDTO>(`/api/gifts/entry/${party.type}/${party.id}`);
      if (!(entry.accepts?.includes(kind) ?? entry.canSend)) {
        setSelectionError(t.gifts.recipientUnavailable);
        return;
      }
      onChange(entry.owner);
      setExpanded(false);
      setInput('');
    } catch (error) {
      setSelectionError(giftError(error));
    } finally {
      setSelecting(false);
    }
  }

  return (
    <div className="gift-target">
      <div className="gift-target-head">
        <span className="muted-text">{t.gifts.recipient}</span>
        {recipient && <strong>{isSelf(recipient) ? t.gifts.self : recipient.name}{!isSelf(recipient) && recipient.username ? ` · @${recipient.username}` : ''}</strong>}
        {!expanded && <button className="btn" type="button" disabled={disabled} onClick={() => setExpanded(true)}>
          {recipient ? t.gifts.changeRecipient : t.gifts.chooseRecipient}
        </button>}
      </div>
      {expanded && <>
        <div className="search-box inline gift-target-search">
          <Search size={18} aria-hidden="true" />
          <input type="search" aria-label={t.gifts.recipientSearch} placeholder={t.gifts.recipientSearch}
            value={input} maxLength={80} disabled={disabled || selecting}
            onChange={e => { setInput(e.target.value); setSelectionError(''); }} />
        </div>
        {!query && <span className="muted-text">{t.tabs.contacts}</span>}
        <div className="gift-recipient-options">
          {allowSelf && !query && <button type="button" className="gift-target-option" aria-pressed={!!recipient && isSelf(recipient)}
            disabled={disabled || selecting} onClick={() => void choose(me)}>
            <Avatar id={me.id} name={me.name} size={34} /> <strong>{t.gifts.self}</strong>
          </button>}
          {[...options.entries()].map(([key, party]) => <button key={key} type="button" className="gift-target-option"
            aria-pressed={selected(party)} disabled={disabled || selecting} onClick={() => void choose(party)}>
            <Avatar id={party.id} name={party.name} fileId={party.avatarFileId} size={34} />
            <span><strong>{party.name}</strong>{party.username && <small className="muted-text">@{party.username}</small>}</span>
          </button>)}
        </div>
        {(selecting || (searching && query !== '@') || (!query && !contacts.data && !contacts.error)) && <Spinner />}
        {(!query && contacts.data || currentSearch?.options) && !options.size && <span className="muted-text">{t.common.nobodyFound}</span>}
        {!query && contacts.error && <div className="gift-actions"><p className="gift-error" role="alert">{giftError(contacts.error)}</p>
          <button className="btn" type="button" onClick={contacts.reload}>{t.gifts.retry}</button></div>}
        {(currentSearch?.error || selectionError) && <p className="gift-error" role="alert">{selectionError || currentSearch?.error}</p>}
      </>}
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
  const visibleRecipients = chat?.recipients.filter(party => matchesRecipient(party, query));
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
                  <input aria-label={t.gifts.findMember} placeholder={t.gifts.recipientSearch}
                    value={query} disabled={busy} onChange={e => setQuery(e.target.value)} />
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
              ) : !review && <GiftTarget recipient={recipient} onChange={setRecipient} me={me} kind={requiredKind}
                initiallyExpanded={!recipient || (recipient.type === 'user' && recipient.id === me.id)} disabled={busy} />}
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
