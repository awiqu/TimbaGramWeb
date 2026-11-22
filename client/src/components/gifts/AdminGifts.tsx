import {
  GIFT_DEFAULT_TRAIT_WEIGHTS, GIFT_PAGE_SIZE, GIFT_TRAIT_KINDS, giftAdminCommandSchema,
  type GiftAdminRelease, type GiftListingDTO, type GiftReleaseTerms, type GiftRollout, type GiftTrait,
} from '@timba/shared';
import { useRef, useState } from 'react';
import { type GiftAdminInput, sendGiftAdminCommand, uploadGiftArt, useGiftResource } from '../../lib/gifts';
import { toast, toastError, useStore } from '../../store';
import { t } from '../../strings';
import { Spinner } from '../ui';
import { GiftArt, giftArtUrl } from './GiftArt';
import { giftError } from './GiftPurchase';

const a = t.gifts.admin;
const emptyTerms: GiftReleaseTerms = {
  title: '', image: '', price: 10, supply: null, buyerLimit: null, upgradePrice: null, traits: null,
};
function defaultTraits(): NonNullable<GiftReleaseTerms['traits']> {
  const variants = (kind: string) => GIFT_DEFAULT_TRAIT_WEIGHTS.map((weight, i) => ({ key: `${kind}-${i + 1}`, name: '', weight, image: '' }));
  return { model: variants('model'), background: variants('background'), pattern: variants('pattern') };
}

export default function AdminGifts() {
  const viewer = useStore(s => s.me!.id);
  const { data, error, reload } = useGiftResource<{ releases: GiftAdminRelease[]; rollout: GiftRollout }>('/api/gifts/admin', viewer);
  const [selected, setSelected] = useState('');
  const [editing, setEditing] = useState(false);
  const release = data?.releases.find(item => item.release === selected);
  if (error) return <div className="form-pad gift-stack"><p role="alert">{giftError(error)}</p>
    <button className="btn" onClick={reload}>{t.gifts.retry}</button></div>;
  if (!data) return <Spinner />;
  return <div className="form-pad gift-stack gift-admin">
    <RolloutSettings key={JSON.stringify(data.rollout)} initial={data.rollout} viewer={viewer} />
    <label className="field"><span>{t.gifts.release}</span>
      <select value={selected} onChange={e => { setSelected(e.target.value); setEditing(!!e.target.value); }}>
        <option value="">{a.newRelease}</option>
        {data.releases.map(item => <option key={item.release} value={item.release}>
          {item.title} · {a[item.status]}{item.publishedAt && item.publishedAt > Date.now() ? ` · ${new Date(item.publishedAt).toLocaleString()}` : ''}
        </option>)}
      </select>
    </label>
    {!editing && <button className="btn" onClick={() => setEditing(true)}>{a.newRelease}</button>}
    {editing && <ReleaseEditor key={release?.release ?? ''} viewer={viewer} release={release}
      onCreate={id => setSelected(id)} />}
    <ModerateMarket viewer={viewer} />
  </div>;
}

function RolloutSettings({ initial, viewer }: { initial: GiftRollout; viewer: number }) {
  const [mode, setMode] = useState(initial.mode);
  const [list, setList] = useState(initial.testers.join(', '));
  const [busy, setBusy] = useState(false);
  const entries = list.split(/[ ,\n]+/).filter(Boolean);
  const testers = entries.every(value => /^\d+$/.test(value)) ? entries.map(Number) : [NaN];
  const valid = testers.length <= 500 && testers.every(id => Number.isSafeInteger(id) && id > 0);
  async function save() {
    setBusy(true);
    try { await sendGiftAdminCommand(viewer, { action: 'rollout', mode, testers }); toast(a.saved); }
    catch (e) { toastError(e); }
    finally { setBusy(false); }
  }
  return <section className="gift-editor gift-stack">
    <label className="field"><span>{a.rollout}</span><select value={mode} onChange={e => setMode(e.target.value as GiftRollout['mode'])}>
      <option value="off">{a.off}</option><option value="test">{a.test}</option><option value="all">{a.all}</option>
    </select></label>
    {mode === 'test' && <label className="field"><span>{a.testers}</span><input value={list} onChange={e => setList(e.target.value)} /></label>}
    <button className="btn primary" disabled={!valid || busy} onClick={() => void save()}>{t.gifts.save}</button>
  </section>;
}

function imageData(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(file);
  });
}

function ArtInput({ title, path, setPath, viewer, disabled }: {
  title: string; path: string; setPath: (path: string) => void; viewer: number; disabled?: boolean;
}) {
  const [uploading, setUploading] = useState(false);
  async function upload(file: File) {
    setUploading(true);
    try {
      if (file.size > 3_145_728) throw new Error(a.invalidArt);
      const receipt = await uploadGiftArt(viewer, await imageData(file));
      if (receipt.image) setPath(receipt.image);
    } catch (e) { toastError(e); }
    finally { setUploading(false); }
  }
  return <div className="gift-admin-art">
    {path && <img src={giftArtUrl(path)} alt="" />}
    <label className="field"><span>{title}</span>
      <input type="file" accept="image/png,image/jpeg,image/webp,image/avif" aria-label={title}
        disabled={uploading || disabled} onChange={e => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
          e.target.value = '';
        }} /></label>
  </div>;
}

function numericDate(t: number | null) {
  if (t === null) return '';
  const date = new Date(t);
  return new Date(t - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function ReleaseEditor({ viewer, release, onCreate }: {
  viewer: number; release?: GiftAdminRelease; onCreate: (id: string) => void;
}) {
  const [key, setKey] = useState(release?.release ?? '');
  const [version, setVersion] = useState(release?.version ?? null);
  const [terms, setTerms] = useState<GiftReleaseTerms>(release ?? emptyTerms);
  const [scheduled, setScheduled] = useState(numericDate(release?.publishedAt ?? null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const update = (patch: Partial<GiftReleaseTerms>) => setTerms(current => ({ ...current, ...patch }));
  const limitedDraft = useRef<Pick<GiftReleaseTerms, 'supply' | 'upgradePrice' | 'traits'> | undefined>(undefined);
  function setLimited(limited: boolean) {
    if (!limited) {
      limitedDraft.current = { supply: terms.supply, upgradePrice: terms.upgradePrice, traits: terms.traits };
      update({ supply: null, upgradePrice: null, traits: null });
      return;
    }
    const previous = limitedDraft.current;
    update({
      supply: previous?.supply ?? 100,
      upgradePrice: Math.max(previous?.upgradePrice ?? 0, terms.price + 1),
      traits: previous?.traits ?? release?.presetTraits ?? defaultTraits(),
    });
  }
  async function run(command: GiftAdminInput) {
    if (lock.current) return;
    const parsed = giftAdminCommandSchema.safeParse({ ...command, requestId: '00000000-0000-0000-0000-000000000000' });
    if (!parsed.success) {
      const missing = GIFT_TRAIT_KINDS.filter(kind =>
        terms.traits?.[kind].some(trait => !trait.name.trim() || !trait.image));
      setError(command.action === 'release' && missing.length
        ? a.incompleteTraits(missing.map(kind => t.gifts[kind]).join(', '))
        : [...new Set(parsed.error.issues.filter(issue => issue.code === 'custom').map(issue => issue.message))].join(' · ') || a.invalidInput);
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await sendGiftAdminCommand(viewer, command);
      if (result.version) setVersion(result.version);
      if (!release && command.action === 'release') onCreate(command.release);
      toast(a.saved);
    } catch (e) { setError(giftError(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  const publish = (status: 'published' | 'paused', at: number | null) => {
    if (version !== null) void run({ action: 'publication', release: key, expectedVersion: version, status, publishedAt: at });
  };
  const date = scheduled ? new Date(scheduled).getTime() : null;

  return <section className="gift-editor gift-stack">
    {release && <p className="muted-text">{a[release.status]} · {a.soldCount(release.sold)}</p>}
    <div className="gift-editor-fields">
      <label className="field"><span>{a.key}</span><input maxLength={48} value={key}
        disabled={!!release || busy} onChange={e => setKey(e.target.value)} /></label>
      <label className="field"><span>{a.title}</span><input maxLength={80} value={terms.title}
        disabled={busy} onChange={e => update({ title: e.target.value })} /></label>
      <label className="field"><span>{t.gifts.price}</span><input type="number" min={1} step={1}
        value={terms.price || ''} disabled={busy} onChange={e => update({ price: Number(e.target.value) })} /></label>
      <label className="field"><span>{a.buyerLimit}</span><input type="number" min={1} step={1} value={terms.buyerLimit ?? ''}
        disabled={busy} onChange={e => update({ buyerLimit: e.target.value ? Number(e.target.value) : null })} /></label>
    </div>
    <ArtInput title={a.art} path={terms.image} setPath={image => update({ image })} viewer={viewer} disabled={busy} />
    <label className="gift-check"><input type="checkbox" checked={terms.supply !== null} disabled={busy || !!release?.sold}
      onChange={e => setLimited(e.target.checked)} />{a.limited}</label>
    {terms.supply !== null && terms.traits && <>
      <div className="gift-editor-fields">
        <label className="field"><span>{a.supply}</span><input type="number" min={1} step={1}
          value={terms.supply || ''} disabled={busy} onChange={e => update({ supply: Number(e.target.value) })} /></label>
        <label className="field"><span>{a.upgradePrice}</span><input type="number" min={terms.price + 1} step={1}
          value={terms.upgradePrice || ''} disabled={busy} onChange={e => update({ upgradePrice: Number(e.target.value) })} /></label>
      </div>
      {GIFT_TRAIT_KINDS.map(kind => <details className="gift-editor" key={kind}>
        <summary>{t.gifts[kind]}</summary>
        <div className="gift-stack">
          {terms.traits![kind].map((trait, index) => {
            const updateTrait = (patch: Partial<GiftTrait>) => setTerms(current => {
              if (!current.traits) return current;
              const variants = current.traits[kind].map((item, i) => i === index ? { ...item, ...patch } : item);
              return { ...current, traits: { ...current.traits, [kind]: variants } };
            });
            return <div className="gift-editor-fields" key={trait.key}>
              <label className="field"><span>{a.name}</span><input value={trait.name} maxLength={60}
                disabled={busy} onChange={e => updateTrait({ name: e.target.value })} /></label>
              <label className="field"><span>{a.weight}</span><input type="number" value={trait.weight || ''} min={1} max={100}
                disabled={busy} onChange={e => updateTrait({ weight: Number(e.target.value) })} /></label>
              <ArtInput title={a.upload} path={trait.image} setPath={image => updateTrait({ image })} viewer={viewer} disabled={busy} />
            </div>;
          })}
        </div>
      </details>)}
    </>}
    <div className="gift-actions">
      <button className="btn primary" disabled={busy} onClick={() => void run({ action: 'release', release: key, expectedVersion: version, terms })}>
        {t.gifts.save}
      </button>
    </div>
    {release && version !== null && <>
      <label className="field"><span>{a.publishAt}</span><input type="datetime-local" value={scheduled}
        onChange={e => setScheduled(e.target.value)} disabled={busy} /></label>
      <div className="gift-actions">
        <button className="btn" disabled={busy} onClick={() => publish('published', null)}>{a.publish}</button>
        <button className="btn" disabled={busy || date === null || !Number.isFinite(date)} onClick={() => publish('published', date)}>{a.schedule}</button>
        {release.status === 'published' && <button className="btn danger-outline" disabled={busy}
          onClick={() => publish('paused', null)}>{a.pause}</button>}
      </div>
    </>}
    {error && <p className="gift-error" role="alert">{error}</p>}
  </section>;
}

function ModerateMarket({ viewer }: { viewer: number }) {
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const resource = useGiftResource<{ items: GiftListingDTO[]; hasMore: boolean }>(`/api/gifts/market?offset=${offset}`, viewer);
  async function remove(lot: string) {
    setBusy(true);
    try { await sendGiftAdminCommand(viewer, { action: 'moderate', lot }); toast(a.saved); }
    catch (e) { toastError(e); }
    finally { setBusy(false); }
  }
  return <section className="gift-editor gift-stack">
    <h3>{a.moderation}</h3>
    {resource.error && <button className="btn" onClick={resource.reload}>{t.gifts.retry}</button>}
    {!resource.data && !resource.error && <Spinner />}
    {resource.data?.items.length === 0 && <p className="muted-text">{t.gifts.noLots}</p>}
    {resource.data?.items.map(lot => <div className="gift-moderate" key={lot.id}>
      <GiftArt gift={lot.card} />
      <span>{lot.card.title} #{lot.card.number} · {t.gifts.coins(lot.price)}</span>
      <button className="btn danger-outline" disabled={busy} onClick={() => void remove(lot.id)}>{t.gifts.unlist}</button>
    </div>)}
    {!!(offset || resource.data?.hasMore) && <div className="gift-actions">
      <button className="btn" disabled={!offset} onClick={() => setOffset(offset - GIFT_PAGE_SIZE)}>{t.common.back}</button>
      <button className="btn" disabled={!resource.data?.hasMore} onClick={() => setOffset(offset + GIFT_PAGE_SIZE)}>{t.gifts.next}</button>
    </div>}
  </section>;
}
