import type {
  AdminGameDef,
  AdminGameHas,
  AdminGameSaveDTO,
  AdminGameSaveDetail,
  AdminGameSavesPage,
  AdminGameSort,
  AdminGamesSummary,
  ClickerBackupDTO,
  SaveField,
} from '@timba/shared';
import { Big, SUBWAY_SKINS, adminGame, formatBig, parseBig, validFieldValue } from '@timba/shared';
import { ArrowDown, ArrowUp, ChevronRight, RotateCcw, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { get, post, put } from '../lib/api';
import { plural, viewerDate } from '../lib/format';
import { toast, toastError } from '../store';
import { t } from '../strings';
import { AdminUserModal } from './AdminUser';
import { gameMeta } from './games/meta';
import { Avatar, Confirm, Modal, Spinner, Toggle } from './ui';

const PAGE = 40;
const SORTS: AdminGameSort[] = ['updated', 'progress', 'name'];
const HAS: AdminGameHas[] = ['yes', 'no'];

const nf = (n: number) => n.toLocaleString('ru-RU');
const big = (v: unknown) => formatBig(Big.decode(v));
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const gameName = (id: string) => t.games.list[id]?.[0] ?? id;
const dateTime = (ts: number) => new Date(ts).toLocaleString(t.locale, { dateStyle: 'short', timeStyle: 'short' });

/** a progress number the way its game shows it: «1 200», «0:45», «12,5%» */
function progressText(def: AdminGameDef, n: number): string {
  if (def.unit === 'seconds') return t.games.rating.units.seconds(n);
  if (def.unit === 'percent') return `${nf(n)}%`;
  return nf(n);
}

/** What a row shows besides the progress, for the games that keep more than a record. */
function details(item: AdminGameSaveDTO): string {
  const v = item.values;
  const a = t.adminGames;
  switch (item.game) {
    case 'clicker':
      return a.detailClicker(big(v['clicker.total']), big(v['clicker.cores']), formatBig(num(v['clicker.clicks'])));
    case 'subway': {
      const balance = Math.max(0, Math.floor(num(v['subway:earned']) - num(v['subway:spent'])));
      // the first skin is free and always owned
      return a.detailSubway(nf(balance), 1 + SUBWAY_SKINS.filter((id) => num(v[`subway:own:${id}`]) > 0).length);
    }
    case 'helix':
      return a.detailHelix(num(v['helix:level']) || 1, nf(num(v['helix:bestScore'])));
    default:
      return '';
  }
}

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setV(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return v;
}

/** a number typed in the range fields: empty or not a number means no bound */
const bound = (text: string): string => {
  const n = Number(text.replace(/\s/g, '').replace(',', '.'));
  return text.trim() === '' || !Number.isFinite(n) ? '' : String(n);
};

/** Admin panel → «Игры»: the progress of every player in every game, found by game, name and progress, and set by hand. */
export default function AdminGames({ userFilter }: { userFilter: { id: number; name: string } | null }) {
  const [game, setGame] = useState('');
  const [query, setQuery] = useState('');
  const [has, setHas] = useState<AdminGameHas | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<AdminGameSort>('updated');
  const [desc, setDesc] = useState(true);
  const [user, setUser] = useState(userFilter);

  const [items, setItems] = useState<AdminGameSaveDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<AdminGamesSummary | null>(null);
  const [open, setOpen] = useState<AdminGameSaveDTO | null>(null);
  const seq = useRef(0);
  const chips = useRef<HTMLDivElement>(null);

  const q = useDebounced(query.trim());
  const min = useDebounced(bound(from));
  const max = useDebounced(bound(to));
  const def = game ? adminGame(game) : undefined;
  // a range means something inside one game only: every game counts in its own units
  const ranged = !!def && has !== 'no';

  const params = useCallback(
    (offset: number) => {
      const p = new URLSearchParams({ sort, order: desc ? 'desc' : 'asc', offset: String(offset), limit: String(PAGE) });
      if (game) p.set('game', game);
      if (q) p.set('q', q);
      if (user) p.set('userId', String(user.id));
      if (has) p.set('has', has);
      if (ranged && min) p.set('min', min);
      if (ranged && max) p.set('max', max);
      return p.toString();
    },
    [sort, desc, game, q, user, has, ranged, min, max],
  );

  const load = useCallback(
    async (more = false, offset = 0) => {
      const my = ++seq.current;
      setLoading(true);
      try {
        const page = await get<AdminGameSavesPage>(`/api/admin/games/saves?${params(offset)}`);
        // an older answer must not overwrite a newer one
        if (my !== seq.current) return;
        setItems((cur) => (more ? [...cur, ...page.items] : page.items));
        setTotal(page.total);
      } catch (e) {
        toastError(e);
      } finally {
        if (my === seq.current) setLoading(false);
      }
    },
    [params],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const loadSummary = useCallback(() => get<AdminGamesSummary>('/api/admin/games').then(setSummary).catch(toastError), []);
  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  // the chosen game scrolls into view in the row of games
  useEffect(() => {
    chips.current?.querySelector<HTMLElement>('.gm-chip.on')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [game]);

  function pickGame(id: string) {
    setGame(id);
    setFrom('');
    setTo('');
    // inside one game the list is a table of results, best first; across games it is the latest first
    if (id && sort === 'updated') {
      setSort('progress');
      setDesc(true);
    } else if (!id && sort === 'progress') {
      setSort('updated');
      setDesc(true);
    }
  }

  function pickSort(next: AdminGameSort) {
    setSort(next);
    // names go from А to Я, everything else starts with the newest or the best
    setDesc(next !== 'name');
  }

  const refresh = () => {
    void load();
    void loadSummary();
  };
  const filtered = !!(game || q || user || has);
  const orderLabel = t.adminGames.orders[sort]![desc ? 1 : 0]!;
  const visibleGames = useMemo(() => summary?.games.filter((g) => g.players > 0 || g.game === game) ?? [], [summary, game]);
  const stats = summary && `${nf(summary.players)} ${plural(summary.players, ...t.adminGames.players)}`;

  return (
    <div className="gm-tab">
      <div className="settings-caption">{t.adminGames.title}</div>
      {stats && (
        <div className="gm-summary">
          <b>{stats}</b>
          <span className="muted-text">
            {filtered ? `${t.adminGames.found} ` : ''}
            {nf(total)} {plural(total, ...t.adminGames.saves)}
          </span>
        </div>
      )}

      <div className="gm-games" ref={chips}>
        <button className={`gm-chip all${!game ? ' on' : ''}`} onClick={() => pickGame('')}>
          {t.adminGames.allGames}
          {summary && <small>{summary.players}</small>}
        </button>
        {visibleGames.map((g) => {
          const meta = gameMeta(g.game);
          return (
            <button key={g.game} className={`gm-chip${game === g.game ? ' on' : ''}`} onClick={() => pickGame(game === g.game ? '' : g.game)}>
              <span className="gm-chip-icon" style={{ background: meta?.color }}>
                {meta?.icon}
              </span>
              {gameName(g.game)}
              <small>{g.players}</small>
            </button>
          );
        })}
      </div>

      <div className="gm-tools">
        <label className="labels-search">
          <Search size={16} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.adminGames.search} />
          {query && (
            <button className="icon-btn small" onClick={() => setQuery('')} aria-label={t.common.clear}>
              <X size={16} />
            </button>
          )}
        </label>
        {user && (
          <div className="gm-user-filter">
            <span>{t.adminGames.only(user.name ? `@${user.name}` : `#${user.id}`)}</span>
            <button onClick={() => setUser(null)}>{t.adminGames.clearUser}</button>
          </div>
        )}
        <div className="gm-selects">
          <select value={has} onChange={(e) => setHas(e.target.value as AdminGameHas | '')} aria-label={t.adminGames.has.all}>
            <option value="">{t.adminGames.has.all}</option>
            {HAS.map((h) => (
              <option key={h} value={h}>
                {t.adminGames.has[h]}
              </option>
            ))}
          </select>
          <div className="gm-sort">
            <select value={sort} onChange={(e) => pickSort(e.target.value as AdminGameSort)} aria-label={t.adminGames.sortBy}>
              {SORTS.filter((s) => s !== 'progress' || game).map((s) => (
                <option key={s} value={s}>
                  {t.adminGames.sorts[s]}
                </option>
              ))}
            </select>
            <button className="icon-btn" onClick={() => setDesc((d) => !d)} aria-label={orderLabel} title={orderLabel}>
              {desc ? <ArrowDown size={18} /> : <ArrowUp size={18} />}
            </button>
          </div>
        </div>
        {def && has !== 'no' ? (
          <div className="gm-range">
            <label>
              <span>{t.adminGames.from}</span>
              <input inputMode="decimal" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              <span>{t.adminGames.to}</span>
              <input inputMode="decimal" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <small>{t.adminGames.unitFilter[def.unit]}</small>
          </div>
        ) : (
          has !== 'no' && <div className="gm-range-hint muted-text">{t.adminGames.rangeNeedsGame}</div>
        )}
      </div>

      {loading && !items.length && <Spinner />}
      {!loading && !items.length && <div className="muted-text labels-empty">{summary && !summary.players ? t.adminGames.emptyAll : t.adminGames.empty}</div>}

      <div className="gm-list">
        {items.map((item, i) => (
          <SaveRow key={`${item.user.id}:${item.game}`} item={item} showGame={!game} index={i % PAGE} onOpen={() => setOpen(item)} />
        ))}
      </div>

      {items.length < total && (
        <button className="btn small labels-more" disabled={loading} onClick={() => void load(true, items.length)}>
          {t.adminGames.more(total - items.length)}
        </button>
      )}

      {open && <SaveModal item={open} onClose={() => setOpen(null)} onChanged={refresh} />}
    </div>
  );
}

function SaveRow({ item, showGame, index, onOpen }: { item: AdminGameSaveDTO; showGame: boolean; index: number; onOpen: () => void }) {
  const def = adminGame(item.game)!;
  const meta = gameMeta(item.game);
  const more = details(item);
  return (
    <button className="gm-row" style={{ animationDelay: `${Math.min(index, 8) * 30}ms` }} onClick={onOpen}>
      <Avatar id={item.user.id} name={item.user.name} fileId={item.user.avatarFileId} size={44} />
      <span className="gm-who">
        <b>
          {item.user.name}
          {item.user.isBanned && <i className="gm-tag danger">{t.adminGames.banned}</i>}
        </b>
        <small>
          @{item.user.username}
          {showGame && (
            <>
              {' · '}
              <span className="gm-game">
                {meta?.icon} {gameName(item.game)}
              </span>
            </>
          )}
        </small>
        {more && <small className="gm-more">{more}</small>}
        <small className="gm-when">
          {t.adminGames.updatedAt(viewerDate(item.updatedAt))}
          {item.editedAt > 0 && <i className="gm-tag">{t.adminGames.edited}</i>}
        </small>
      </span>
      <span className={`gm-progress${item.progress === null ? ' none' : ''}`}>
        {item.progress === null ? (
          <em>{t.adminGames.none}</em>
        ) : (
          <>
            <b>{progressText(def, item.progress)}</b>
            <small>{t.adminGames.unitLabel[def.unit]}</small>
          </>
        )}
      </span>
      <ChevronRight size={18} className="gm-chevron" />
    </button>
  );
}

// ---------- one save ----------

/** What an input shows for a saved value (one that is not saved yet is the start: no record, the first level, nothing). */
function toText(f: SaveField, v: unknown): string {
  if (v === undefined) return f.kind === 'flag' ? '0' : nf(f.min ?? 0);
  if (f.kind === 'flag') return num(v) > 0 ? '1' : '0';
  if (f.kind === 'big') return typeof v === 'number' && v < 1e15 ? nf(v) : big(v);
  if (f.kind === 'decimal') return String(v).replace('.', ',');
  return nf(num(v));
}

type Parsed = { ok: true; value: number | [number, number] } | { ok: false };

function parseText(f: SaveField, text: string): Parsed {
  const s = text.trim();
  if (f.kind === 'flag') return { ok: true, value: s === '1' ? 1 : 0 };
  if (f.kind === 'big') {
    const b = parseBig(s);
    const value = b?.encode();
    return value !== undefined && validFieldValue(f, value) ? { ok: true, value } : { ok: false };
  }
  const n = Number(s.replace(/\s/g, '').replace(',', '.'));
  return s !== '' && Number.isFinite(n) && validFieldValue(f, n) ? { ok: true, value: n } : { ok: false };
}

function fieldLabel(f: SaveField): string {
  const a = t.adminGames;
  const known = a.fields[f.id];
  if (known) return known;
  const up = /^subway:up:(.+)$/.exec(f.id);
  if (up) return a.upgradeLevel(t.games.subway.upgrades[up[1]!]?.[0] ?? up[1]!);
  const own = /^subway:own:(.+)$/.exec(f.id);
  if (own) return t.games.subway.skins[own[1]!]?.[0] ?? own[1]!;
  return a.recordField;
}

/** The limits of a field (a clicker number has none worth telling: how to type one is said once in the note). */
function fieldHint(f: SaveField): string {
  const a = t.adminGames;
  if (f.kind === 'flag' || f.kind === 'big') return '';
  const max = nf(f.max ?? 0);
  return f.least !== undefined ? a.hintRecord(nf(f.least), max) : a.hintRange(nf(f.min ?? 0), max);
}

type Asking = { kind: 'reset' } | { kind: 'restore'; backup: ClickerBackupDTO };

/** The window of one player's save of one game: its numbers can be set, all of it reset, the clicker's copies taken back. */
function SaveModal({ item, onClose, onChanged }: { item: AdminGameSaveDTO; onClose: () => void; onChanged: () => void }) {
  const def = adminGame(item.game)!;
  const meta = gameMeta(item.game);
  const [detail, setDetail] = useState<AdminGameSaveDetail | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [profile, setProfile] = useState(false);

  const show = useCallback(
    (d: AdminGameSaveDetail) => {
      setDetail(d);
      setDrafts(Object.fromEntries(def.fields.map((f) => [f.id, toText(f, d.values[f.id])])));
    },
    [def],
  );

  useEffect(() => {
    get<AdminGameSaveDetail>(`/api/admin/games/saves/${item.user.id}/${item.game}`)
      .then(show)
      .catch((e) => {
        toastError(e);
        onClose();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.user.id, item.game]);

  const initial = useMemo(() => Object.fromEntries(def.fields.map((f) => [f.id, toText(f, detail?.values[f.id])])), [def, detail]);
  const state = def.fields.map((f) => {
    const text = drafts[f.id] ?? '';
    const changed = text !== initial[f.id];
    return { f, text, changed, parsed: changed ? parseText(f, text) : null };
  });
  const changed = state.filter((x) => x.changed);
  const invalid = changed.some((x) => !x.parsed?.ok);

  async function run(action: () => Promise<AdminGameSaveDetail>, done: string) {
    setBusy(true);
    try {
      show(await action());
      toast(done);
      onChanged();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    run(() => {
      const values: Record<string, number | [number, number]> = {};
      for (const x of changed) if (x.parsed?.ok) values[x.f.id] = x.parsed.value;
      return put<AdminGameSaveDetail>('/api/admin/games/saves', { userId: item.user.id, game: item.game, values });
    }, t.adminGames.saved);

  const a = t.adminGames;
  const fresh = !!detail && Object.keys(detail.values).length === 0;
  let lastGroup = '';
  return (
    <Modal
      title={
        <>
          {meta?.icon} {gameName(item.game)}
        </>
      }
      onClose={onClose}
      className="gm-modal"
      wide
      footer={
        <>
          <button className="btn text danger gm-reset" disabled={busy || !detail} onClick={() => setAsking({ kind: 'reset' })}>
            {a.reset}
          </button>
          <button className="btn primary" disabled={busy || !changed.length || invalid} onClick={() => void save()}>
            {a.save}
          </button>
        </>
      }
    >
      <div className="gm-hero">
        <Avatar id={item.user.id} name={item.user.name} fileId={item.user.avatarFileId} size={56} />
        <div className="gm-hero-text">
          <h3>
            {item.user.name}
            {item.user.isBanned && <i className="gm-tag danger">{a.banned}</i>}
          </h3>
          <button className="gm-link" onClick={() => setProfile(true)} title={a.openPlayer}>
            @{item.user.username}
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
      <div className="gm-facts">
        <span>
          {a.lastUpdate}: <b>{detail ? (detail.updatedAt ? dateTime(detail.updatedAt) : a.never) : '…'}</b>
        </span>
        {!!detail?.editedAt && (
          <span>
            {a.lastEdit}: <b>{dateTime(detail.editedAt)}</b>
          </span>
        )}
      </div>

      {!detail ? (
        <Spinner />
      ) : (
        <>
          <p className="muted-text gm-note">
            {fresh ? a.emptySave : a.note}
            {def.fields.some((f) => f.kind === 'big') && ` ${a.bigTip}`}
          </p>
          {state.map(({ f, text, changed: dirty, parsed }) => {
            const heading = f.group !== lastGroup ? a.groups[f.group] : null;
            lastGroup = f.group;
            const bad = dirty && !parsed?.ok;
            const hint = f.kind === 'big' ? (bad ? a.hintBig : '') : fieldHint(f);
            return (
              <div key={f.id}>
                {heading && <div className="settings-caption gm-group">{heading}</div>}
                <div className={`gm-field${dirty ? ' changed' : ''}${bad ? ' invalid' : ''}`}>
                  <div className="gm-field-label">
                    <b>{fieldLabel(f)}</b>
                    <small>{bad ? `${a.invalid}: ${hint}` : hint}</small>
                  </div>
                  {f.kind === 'flag' ? (
                    <Toggle checked={text === '1'} onChange={(on) => setDrafts({ ...drafts, [f.id]: on ? '1' : '0' })} />
                  ) : (
                    <label className="gm-input">
                      <input
                        inputMode={f.kind === 'big' ? 'text' : f.kind === 'decimal' ? 'decimal' : 'numeric'}
                        value={text}
                        placeholder="—"
                        aria-invalid={bad}
                        onChange={(e) => setDrafts({ ...drafts, [f.id]: e.target.value })}
                        onKeyDown={(e) => e.key === 'Enter' && !busy && changed.length && !invalid && void save()}
                      />
                      {f.id === def.main && <span>{a.unitFilter[def.unit]}</span>}
                    </label>
                  )}
                  <button
                    className="icon-btn small gm-revert"
                    style={{ visibility: dirty ? 'visible' : 'hidden' }}
                    tabIndex={dirty ? 0 : -1}
                    aria-label={a.revert}
                    title={a.revert}
                    onClick={() => setDrafts({ ...drafts, [f.id]: initial[f.id]! })}
                  >
                    <RotateCcw size={16} />
                  </button>
                </div>
              </div>
            );
          })}

          {item.game === 'clicker' && (
            <>
              <div className="settings-caption gm-group">{a.backups}</div>
              <p className="muted-text gm-note">{a.backupsHint}</p>
              {!detail.backups.length && <div className="muted-text">{a.backupsNone}</div>}
              {detail.backups.map((b) => (
                <div key={b.id} className="gm-backup">
                  <div>
                    <b>
                      {dateTime(b.savedAt)}
                      {b.pinned && <i className="gm-tag">{a.backupBefore}</i>}
                    </b>
                    <small className="muted-text">{a.backupLine(b.resets, nf(num(b.cores)), big(b.total))}</small>
                  </div>
                  <button className="btn small" disabled={busy} onClick={() => setAsking({ kind: 'restore', backup: b })}>
                    {a.restore}
                  </button>
                </div>
              ))}
            </>
          )}
        </>
      )}

      {asking?.kind === 'reset' && (
        <Confirm
          title={a.resetTitle(gameName(item.game))}
          text={a.resetText(item.user.name) + (item.game === 'clicker' ? a.resetKept : '')}
          confirmLabel={a.resetConfirm}
          danger
          onClose={() => setAsking(null)}
          onConfirm={() => void run(() => post<AdminGameSaveDetail>('/api/admin/games/saves/reset', { userId: item.user.id, game: item.game }), a.resetDone)}
        />
      )}
      {asking?.kind === 'restore' && (
        <Confirm
          title={a.restoreTitle}
          text={a.restoreText}
          confirmLabel={a.restore}
          onClose={() => setAsking(null)}
          onConfirm={() =>
            void run(() => post<AdminGameSaveDetail>(`/api/admin/games/clicker/${item.user.id}/backups/${asking.backup.id}/restore`), a.restored)
          }
        />
      )}
      {profile && <AdminUserModal userId={item.user.id} onClose={() => setProfile(false)} onChanged={onChanged} />}
    </Modal>
  );
}
