import type { MessageDTO, MessageSearchResult, SavedMetaDTO } from '@timba/shared';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, put } from '../lib/api';
import { messagePreview } from '../lib/format';
import { setPendingJump, toast, toastError, ui, useIsPremium } from '../store';
import { t } from '../strings';
import { Modal, Spinner } from './ui';
import { emptyFilters, filterParams, SearchFilters } from './SearchFilters';

export function SavedMetaModal({ message, onClose }: { message: MessageDTO; onClose: () => void }) {
  const premium = useIsPremium(); const navigate = useNavigate();
  const [meta, setMeta] = useState<SavedMetaDTO | null>(null), [tags, setTags] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { let stale = false; get<SavedMetaDTO>(`/api/messages/${message.id}/saved-meta`).then(m => { if (!stale) { setMeta(m); setTags(m.tags.join(', ')); setNote(m.note); } }).catch(e => setError(e instanceof Error ? e.message : t.common.error)); return () => { stale = true; }; }, [message.id]);
  async function save() {
    setBusy(true);
    try { await put(`/api/messages/${message.id}/saved-meta`, { tags: tags.split(',').map(v => v.trim()).filter(Boolean), note }); window.dispatchEvent(new Event('saved-meta-update')); onClose(); }
    catch(e) { toastError(e); } finally { setBusy(false); }
  }
  async function source() {
    try { const m = await get<MessageDTO>(`/api/messages/${meta!.sourceId}`); setPendingJump({ chatId: m.chatId, messageId: m.id }); navigate(m.threadId ? `/c/${m.chatId}/t/${m.threadId}` : `/c/${m.chatId}`); onClose(); }
    catch { toast(t.enhance.sourceGone); }
  }
  return <Modal title={t.enhance.tags} onClose={onClose}>{error ? <p className="error-text" role="alert">{error}</p> : !meta ? <Spinner /> : <>
    <p className="saved-excerpt">{messagePreview(message)}</p>
    <label className="field"><span>{t.enhance.tagsHint}</span><input disabled={!premium} maxLength={658} value={tags} onChange={e => setTags(e.target.value)} /></label>
    <label className="field"><span>{t.enhance.note}</span><textarea rows={5} disabled={!premium} maxLength={4096} value={note} onChange={e => setNote(e.target.value)} /></label>
    {!premium && <button className="saved-readonly" onClick={() => { onClose(); navigate('/'); ui.setSidebar('premium'); }}>{t.enhance.readOnly}</button>}
    <div className="ai-actions">{meta.sourceId && <button className="btn" onClick={() => void source()}>{t.enhance.source}</button>}{premium && <button className="btn primary" disabled={busy} onClick={() => void save()}>{t.common.save}</button>}</div>
  </>}</Modal>;
}
export function SavedBar({ chatId, onJump }: { chatId: number; onJump: (id: number) => void }) {
  const [tags, setTags] = useState<string[]>([]), [tag, setTag] = useState(''), [query, setQuery] = useState('');
  const [filters, setFilters] = useState(emptyFilters), [expanded, setExpanded] = useState(false);
  const [result, setResult] = useState<MessageSearchResult | null>(null), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  const params = filterParams(filters); const url = `/api/chats/${chatId}/search?q=${encodeURIComponent(query)}&tag=${encodeURIComponent(tag)}&${params}`;
  useEffect(() => {
    const reload = () => setRevision(v => v+1); window.addEventListener('saved-meta-update', reload);
    return () => window.removeEventListener('saved-meta-update', reload);
  }, []);
  useEffect(() => { void get<string[]>(`/api/chats/${chatId}/saved-tags`).then(setTags).catch(toastError); }, [chatId, revision]);
  useEffect(() => {
    let stale = false; setResult(null);
    if (!tag && !query && !params) return;
    setBusy(true);
    const timer = setTimeout(() => get<MessageSearchResult>(url).then(r => { if (!stale) setResult(r); }).catch(toastError).finally(() => { if (!stale) setBusy(false); }), 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [url, revision]);
  return <div className="saved-tools"><div className="saved-tags"><button className={!tag ? 'active' : ''} onClick={() => setTag('')}>{t.enhance.allTags}</button>{tags.map(s => <button key={s} className={tag === s ? 'active' : ''} onClick={() => setTag(s)}>{s}</button>)}<button onClick={() => setExpanded(v => !v)} aria-expanded={expanded}>{t.sidebar.search}</button></div>
    {expanded && <><input aria-label={t.search.inChat} placeholder={t.search.inChat} value={query} onChange={e => setQuery(e.target.value)} /><SearchFilters value={filters} onChange={setFilters} /></>}
    {result && <div className="chat-search-results">{result.messages.map(m => <button key={m.id} onClick={() => onJump(m.id)}>{messagePreview(m)}</button>)}{result.incomplete && <small>{t.enhance.partial}</small>}{result.hasMore && <button disabled={busy} onClick={async () => {
      const prev = result; setBusy(true); try { const r = await get<MessageSearchResult>(`${url}&before=${prev.nextBefore}`); setResult(current => current === prev ? { ...r, messages: [...prev.messages, ...r.messages] } : current); } catch(e) { toastError(e); } finally { setBusy(false); }
    }}>{t.enhance.continueSearch}</button>}{!result.messages.length && !result.hasMore && <small>{t.common.nothingFound}</small>}</div>}
  </div>;
}
