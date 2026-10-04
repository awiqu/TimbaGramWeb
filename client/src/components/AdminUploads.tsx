import type { AdminUploadDTO, AdminUploadSort, AdminUploadsPage, AdminUploadsSummary, AdminUploadUsage, FileDTO, FileKind } from '@timba/shared';
import { ArrowDown, ArrowUp, Check, CircleDot, FileText, Image as ImageIcon, Mic, Search, Trash2, Video } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { fileUrl, get, post } from '../lib/api';
import { fileSize, plural, viewerDate } from '../lib/format';
import { toast, toastError } from '../store';
import { t } from '../strings';
import MediaViewer from './MediaViewer';
import { Confirm, Spinner } from './ui';

const PAGE = 50;
const KINDS: FileKind[] = ['photo', 'video', 'file', 'voice', 'round'];
const SORTS: AdminUploadSort[] = ['date', 'size', 'kind', 'name', 'chat', 'uploader'];
const USAGES: AdminUploadUsage[] = ['attached', 'avatar', 'sticker', 'unused'];

const kindIcon: Record<FileKind, ReactNode> = {
  photo: <ImageIcon size={22} />,
  video: <Video size={22} />,
  file: <FileText size={22} />,
  voice: <Mic size={22} />,
  round: <CircleDot size={22} />,
};

const toFile = (u: AdminUploadDTO): FileDTO => ({
  id: u.id,
  kind: u.kind,
  mime: u.mime,
  size: u.size,
  name: u.name,
  width: u.width,
  height: u.height,
  duration: u.duration,
  hasThumb: u.hasThumb,
  waveform: null,
});

const filesWord = (n: number) => `${n} ${plural(n, ...t.uploads.files)}`;

type Confirming = { kind: 'one'; item: AdminUploadDTO } | { kind: 'selected' } | { kind: 'all' };

/** Admin panel → «Файлы»: everything that was uploaded, sorted and filtered, with deleting one, several or all. */
export default function AdminUploads() {
  const [kind, setKind] = useState<FileKind | ''>('');
  const [usage, setUsage] = useState<AdminUploadUsage | ''>('');
  const [chatId, setChatId] = useState(0);
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<AdminUploadSort>('date');
  const [desc, setDesc] = useState(true);

  const [items, setItems] = useState<AdminUploadDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<AdminUploadsSummary | null>(null);
  const [selected, setSelected] = useState<Map<string, number>>(new Map());
  const [confirm, setConfirm] = useState<Confirming | null>(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<AdminUploadDTO | null>(null);
  const seq = useRef(0);

  // the search waits for the end of typing
  useEffect(() => {
    const timer = setTimeout(() => setQ(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const params = useCallback(
    (offset: number) => {
      const p = new URLSearchParams({ sort, order: desc ? 'desc' : 'asc', offset: String(offset), limit: String(PAGE) });
      if (kind) p.set('kind', kind);
      if (usage) p.set('usage', usage);
      if (chatId) p.set('chatId', String(chatId));
      if (q) p.set('q', q);
      return p.toString();
    },
    [kind, usage, chatId, q, sort, desc],
  );

  const load = useCallback(
    async (more = false, offset = 0) => {
      const my = ++seq.current;
      setLoading(true);
      try {
        const page = await get<AdminUploadsPage>(`/api/admin/uploads?${params(offset)}`);
        // an older answer must not overwrite a newer one
        if (my !== seq.current) return;
        setItems((cur) => (more ? [...cur, ...page.items] : page.items));
        setTotal(page.total);
        setTotalBytes(page.totalBytes);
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

  const loadSummary = useCallback(() => get<AdminUploadsSummary>('/api/admin/uploads/summary').then(setSummary).catch(toastError), []);
  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const toggle = (u: AdminUploadDTO) =>
    setSelected((cur) => {
      const next = new Map(cur);
      if (next.has(u.id)) next.delete(u.id);
      else if (!u.isSticker) next.set(u.id, u.size);
      return next;
    });
  const pageSelectable = items.filter((u) => !u.isSticker);
  const allOnPage = pageSelectable.length > 0 && pageSelectable.every((u) => selected.has(u.id));
  const togglePage = () =>
    setSelected((cur) => {
      const next = new Map(cur);
      if (allOnPage) pageSelectable.forEach((u) => next.delete(u.id));
      else pageSelectable.forEach((u) => next.set(u.id, u.size));
      return next;
    });
  const selectedBytes = [...selected.values()].reduce((n, x) => n + x, 0);
  const noFilter = !kind && !usage && !chatId && !q;

  async function run(body: { ids?: string[]; all?: boolean; filter?: Record<string, unknown> }) {
    setBusy(true);
    try {
      const r = await post<{ deleted: number; bytes: number; skipped: number }>('/api/admin/uploads/delete', body);
      toast(t.uploads.done(r.deleted, fileSize(r.bytes)) + (r.skipped ? t.uploads.doneSkipped(r.skipped) : ''));
      setSelected(new Map());
      await Promise.all([load(), loadSummary()]);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  const confirmProps = (() => {
    if (!confirm) return null;
    if (confirm.kind === 'one') {
      const item = confirm.item;
      return { title: t.uploads.confirmOne(item.name), onConfirm: () => run({ ids: [item.id] }) };
    }
    if (confirm.kind === 'selected') {
      return { title: t.uploads.confirmSelected(selected.size, fileSize(selectedBytes)), onConfirm: () => run({ ids: [...selected.keys()] }) };
    }
    const filter: Record<string, unknown> = {};
    if (kind) filter.kind = kind;
    if (usage) filter.usage = usage;
    if (chatId) filter.chatId = chatId;
    if (q) filter.q = q;
    return {
      title: (noFilter ? t.uploads.confirmEverything : t.uploads.confirmAll)(total, fileSize(totalBytes)),
      onConfirm: () => run({ all: true, filter }),
    };
  })();

  return (
    <div className="upl-tab">
      <div className="settings-caption">{t.uploads.title}</div>
      <div className="upl-summary">
        <b>{t.uploads.count(total, fileSize(totalBytes))}</b>
        {summary && summary.unused.count > 0 && (
          <button className="upl-link" onClick={() => setUsage('unused')}>
            {t.uploads.unusedTotal(summary.unused.count, fileSize(summary.unused.bytes))}
          </button>
        )}
      </div>

      {summary && (
        <div className="upl-kinds">
          {summary.byKind.map((k) => (
            <button key={k.kind} className={`upl-kind${kind === k.kind ? ' on' : ''}`} onClick={() => setKind(kind === k.kind ? '' : k.kind)}>
              {kindIcon[k.kind]}
              <span>{t.uploads.kinds[k.kind]}</span>
              <small>
                {k.count} · {fileSize(k.bytes)}
              </small>
            </button>
          ))}
        </div>
      )}

      <div className="upl-tools">
        <label className="labels-search">
          <Search size={16} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.uploads.search} />
        </label>
        <div className="upl-selects">
          <select value={kind} onChange={(e) => setKind(e.target.value as FileKind | '')} aria-label={t.uploads.kindAll}>
            <option value="">{t.uploads.kindAll}</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t.uploads.kinds[k]}
              </option>
            ))}
          </select>
          <select value={usage} onChange={(e) => setUsage(e.target.value as AdminUploadUsage | '')} aria-label={t.uploads.usageAll}>
            <option value="">{t.uploads.usageAll}</option>
            {USAGES.map((u) => (
              <option key={u} value={u}>
                {t.uploads.usages[u]}
              </option>
            ))}
          </select>
          <select value={chatId} onChange={(e) => setChatId(Number(e.target.value))} aria-label={t.uploads.chatAll}>
            <option value={0}>{t.uploads.chatAll}</option>
            {summary?.byChat.map((c) => (
              <option key={c.chatId} value={c.chatId}>
                {c.title || `#${c.chatId}`} ({c.count} · {fileSize(c.bytes)})
              </option>
            ))}
          </select>
          <div className="upl-sort">
            <select value={sort} onChange={(e) => setSort(e.target.value as AdminUploadSort)} aria-label={t.uploads.sortBy}>
              {SORTS.map((s) => (
                <option key={s} value={s}>
                  {t.uploads.sorts[s]}
                </option>
              ))}
            </select>
            <button className="icon-btn" onClick={() => setDesc((d) => !d)} aria-label={desc ? t.uploads.descending : t.uploads.ascending} title={desc ? t.uploads.descending : t.uploads.ascending}>
              {desc ? <ArrowDown size={18} /> : <ArrowUp size={18} />}
            </button>
          </div>
        </div>
      </div>

      {loading && !items.length && <Spinner />}
      {!loading && !items.length && <div className="muted-text labels-empty">{t.uploads.empty}</div>}

      <div className="upl-list">
        {items.map((u) => (
          <div key={u.id} className={`upl-row${selected.has(u.id) ? ' on' : ''}`}>
            <button
              className={`upl-check${selected.has(u.id) ? ' on' : ''}`}
              disabled={u.isSticker}
              onClick={() => toggle(u)}
              aria-label={u.name}
              aria-pressed={selected.has(u.id)}
            >
              {selected.has(u.id) && <Check size={14} />}
            </button>
            <button className="upl-thumb" onClick={() => (u.kind === 'photo' || u.kind === 'video' ? setViewing(u) : window.open(fileUrl(u.id), '_blank'))}>
              {u.hasThumb ? <img src={fileUrl(u.id, { thumb: true })} alt="" loading="lazy" /> : u.kind === 'photo' ? <img src={fileUrl(u.id, { preview: true })} alt="" loading="lazy" /> : kindIcon[u.kind]}
            </button>
            <div className="upl-info">
              <div className="upl-name">{u.name}</div>
              <div className="upl-meta">
                <b>{fileSize(u.size)}</b> · {t.uploads.kinds[u.kind]} · {viewerDate(u.createdAt)}
              </div>
              <div className="upl-meta">
                {u.uploader ? `${u.uploader.name} (@${u.uploader.username})` : '—'} · {u.chat ? u.chat.title || `#${u.chat.id}` : t.uploads.noChat}
              </div>
              <div className="upl-badges">
                {u.uses > 1 && <span>{t.uploads.usedIn(u.uses)}</span>}
                {u.isAvatar && <span>{t.uploads.avatar}</span>}
                {u.isSticker && <span>{t.uploads.sticker}</span>}
                {!u.uses && !u.isAvatar && !u.isSticker && <span className="warn">{t.uploads.unused}</span>}
              </div>
            </div>
            <button className="icon-btn danger" disabled={u.isSticker || busy} onClick={() => setConfirm({ kind: 'one', item: u })} aria-label={t.uploads.deleteOne} title={t.uploads.deleteOne}>
              <Trash2 size={18} />
            </button>
          </div>
        ))}
      </div>

      {items.length < total && (
        <button className="btn small labels-more" disabled={loading} onClick={() => void load(true, items.length)}>
          {t.uploads.more(total - items.length)}
        </button>
      )}

      <div className="labels-bar upl-bar">
        <span className="labels-pending">{selected.size ? t.uploads.selected(selected.size, fileSize(selectedBytes)) : ''}</span>
        <button className="btn small" disabled={!items.length} onClick={togglePage}>
          {allOnPage ? t.uploads.clearSelection : t.uploads.selectPage}
        </button>
        {selected.size > 0 && (
          <button className="btn small danger-outline" disabled={busy} onClick={() => setConfirm({ kind: 'selected' })}>
            <Trash2 size={14} /> {t.uploads.deleteSelected}
          </button>
        )}
        <button className="btn small text danger" disabled={busy || !total} onClick={() => setConfirm({ kind: 'all' })}>
          {t.uploads.deleteAll(total)}
        </button>
      </div>

      {confirm && confirmProps && (
        <Confirm title={confirmProps.title} text={t.uploads.confirmText} confirmLabel={t.uploads.deleteButton} danger onClose={() => setConfirm(null)} onConfirm={() => void confirmProps.onConfirm()} />
      )}
      {viewing && <MediaViewer files={[toFile(viewing)]} index={0} onClose={() => setViewing(null)} />}
    </div>
  );
}
