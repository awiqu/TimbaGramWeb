import { Plus, X, Search } from 'lucide-react';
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
  const [tagInput, setTagInput] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const selected = tags.split(',').map(s => s.trim()).filter(Boolean);
  function addTags() { const next = [...new Set([...selected, ...tagInput.split(',').map(s => s.trim()).filter(Boolean)])]; if (next.length > 20 || next.some(s => s.length > 32)) { setError(t.enhance.tagLimits); return; } setTags(next.join(', ')); setTagInput(''); setError(''); }
  useEffect(() => { void get<string[]>(`/api/chats/${message.chatId}/saved-tags`).then(setSuggestions).catch(() => {}); }, [message.chatId]);
  const [error, setError] = useState('');
  useEffect(() => { let stale = false; get<SavedMetaDTO>(`/api/messages/${message.id}/saved-meta`).then(m => { if (!stale) { setMeta(m); setTags(m.tags.join(', ')); setNote(m.note); } }).catch(e => setError(e instanceof Error ? e.message : t.common.error)); return () => { stale = true; }; }, [message.id]);
  async function save() {
    setBusy(true);
    try { await put(`/api/messages/${message.id}/saved-meta`, { tags: [...new Set([...selected, ...tagInput.split(',').map(v => v.trim()).filter(Boolean)])], note }); window.dispatchEvent(new Event('saved-meta-update')); onClose(); }
    catch(e) { toastError(e); } finally { setBusy(false); }
  }
  async function source() {
    try { const m = await get<MessageDTO>(`/api/messages/${meta!.sourceId}`); setPendingJump({ chatId: m.chatId, messageId: m.id }); navigate(m.threadId ? `/c/${m.chatId}/t/${m.threadId}` : `/c/${m.chatId}`); onClose(); }
    catch { toast(t.enhance.sourceGone); }
  }
  return <Modal title={t.enhance.tags} onClose={onClose} className="saved-meta-modal" footer={meta && <div className="ai-actions">{meta.sourceId && <button className="btn" onClick={() => void source()}>{t.enhance.source}</button>}{premium && <button className="btn primary" disabled={busy} onClick={() => void save()}>{t.common.save}</button>}</div>}>{!meta && error ? <p className="error-text" role="alert">{error}</p> : !meta ? <Spinner /> : <>
    <p className="saved-excerpt">{messagePreview(message)}</p>
    <div className="saved-tag-editor"><div className="saved-tag-heading">{t.enhance.tagLabel}<small>{selected.length} / 20</small></div>
      <div className="saved-chip-list">{selected.map(tag => <span key={tag}>{tag}{premium && <button aria-label={t.enhance.removeTag(tag)} onClick={() => setTags(selected.filter(s => s !== tag).join(', '))}><X size={13} /></button>}</span>)}</div>
      {premium && <div className="saved-tag-input"><input aria-label={t.enhance.tagsHint} placeholder={t.enhance.newTag} maxLength={658} value={tagInput} onChange={e => setTagInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTags(); } }} /><button aria-label={t.enhance.addTag} disabled={!tagInput.trim()} onClick={addTags}><Plus size={18} /></button></div>}
      {premium && suggestions.some(s => !selected.includes(s)) && <div className="saved-tag-suggestions"><small>{t.enhance.existingTags}</small>{suggestions.filter(s => !selected.includes(s)).map(s => <button key={s} onClick={() => { if (selected.length < 20) setTags([...selected, s].join(', ')); }}>{s}</button>)}</div>}
    </div>
    <label className="field"><span>{t.enhance.note}</span><textarea rows={5} disabled={!premium} maxLength={4096} placeholder={t.enhance.notePlaceholder} value={note} onChange={e => setNote(e.target.value)} /><small className="saved-note-count">{note.length} / 4096</small></label>
    {!premium && <button className="saved-readonly" onClick={() => { onClose(); navigate('/'); ui.setSidebar('premium'); }}>{t.enhance.readOnly}</button>}
    {error && <p className="error-text" role="alert">{error}</p>}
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
  return <div className="saved-tools"><div className="saved-tags"><button className={!tag ? 'active' : ''} onClick={() => setTag('')}>{t.enhance.allTags}</button>{tags.map(s => <button key={s} className={tag === s ? 'active' : ''} onClick={() => setTag(s)}>{s}</button>)}<button onClick={() => setExpanded(v => !v)} aria-expanded={expanded}><Search size={14} />{t.sidebar.search}</button></div>
    {expanded && <><input aria-label={t.search.inChat} placeholder={t.search.inChat} value={query} onChange={e => setQuery(e.target.value)} /><SearchFilters value={filters} onChange={setFilters} /></>}
    {busy && !result && <div className="saved-loading"><Spinner /></div>}
    {result && <div className="chat-search-results">{result.messages.map(m => <button key={m.id} onClick={() => onJump(m.id)}><span>{messagePreview(m)}</span><small>{new Date(m.createdAt).toLocaleDateString(t.locale)}</small></button>)}{result.incomplete && <small>{t.enhance.partial}</small>}{result.hasMore && <button disabled={busy} onClick={async () => {
      const prev = result; setBusy(true); try { const r = await get<MessageSearchResult>(`${url}&before=${prev.nextBefore}`); setResult(current => current === prev ? { ...r, messages: [...prev.messages, ...r.messages] } : current); } catch(e) { toastError(e); } finally { setBusy(false); }
    }}>{t.enhance.continueSearch}</button>}{!result.messages.length && !result.hasMore && <small>{t.common.nothingFound}</small>}</div>}
  </div>;
}
