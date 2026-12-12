import type { MemberDTO, MessageDTO, MessageSearchResult } from '@timba/shared';
import { ArrowLeft, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { get } from '../lib/api';
import { messagePreview } from '../lib/format';
import { toastError } from '../store';
import { Spinner } from './ui';
import { t } from '../strings';
import { emptyFilters, filterParams, SearchFilters } from './SearchFilters';

function SearchExcerpt({ message, query }: { message: MessageDTO; query: string }) {
  const preview = messagePreview(message) || t.enhance.result;
  const term = query.trim().toLowerCase();
  if (!term) return <span>{preview}</span>;
  const text = message.text?.toLowerCase().includes(term) ? message.text : preview;
  const index = text.toLowerCase().indexOf(term);
  if (index < 0) return <span>{preview}</span>;
  const start = Math.max(0, index - 14);
  const end = index + term.length;
  return (
    <span>
      {start > 0 && '…'}{text.slice(start, index)}
      <mark>{text.slice(index, end)}</mark>
      {text.slice(end, end + 100)}
    </span>
  );
}

export default function ChatSearch({ chatId, initialQuery = '', byAuthor = false, onClose, onJump, onQuery }: {
  chatId: number; initialQuery?: string; byAuthor?: boolean; onClose: () => void;
  onJump: (message: MessageDTO) => void; onQuery: (q: string) => void; onDate: (ts: number) => void;
}) {
  const [q, setQ] = useState(initialQuery), [filters, setFilters] = useState(emptyFilters);
  const [members, setMembers] = useState<MemberDTO[]>();
  const [result, setResult] = useState<MessageSearchResult | null>(null), [loading, setLoading] = useState(false);
  const [error, setError] = useState(false), [retry, setRetry] = useState(0);
  const version = useRef(0), moreBusy = useRef(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const params = filterParams(filters);
  const url = `/api/chats/${chatId}/search?q=${encodeURIComponent(q.trim())}&${params}`;
  useEffect(() => {
    let stale = false; setMembers(undefined);
    if (byAuthor) void get<MemberDTO[]>(`/api/chats/${chatId}/members`).then(r => { if (!stale) setMembers(r); }).catch(() => {});
    return () => { stale = true; };
  }, [chatId, byAuthor]);
  useEffect(() => {
    const current = ++version.current;
    resultsRef.current?.scrollTo({ top: 0 });
    onQuery(q.trim()); moreBusy.current = false; setResult(null); setError(false);
    // An empty search should not flash a loading indicator or fetch an empty archive.
    if (!q.trim() && !params) { setLoading(false); return () => { version.current++; }; }
    setLoading(true);
    const timer = setTimeout(() => get<MessageSearchResult>(url).then(r => { if (version.current === current) setResult(r); }).catch(e => { if (version.current === current) { setError(true); toastError(e); } }).finally(() => { if (version.current === current) setLoading(false); }), 300);
    return () => { version.current++; clearTimeout(timer); };
  }, [url, retry, onQuery]);
  async function more() {
    if (!result?.hasMore || result.nextBefore === undefined || loading || moreBusy.current) return;
    const current = result, requestVersion = version.current; moreBusy.current = true; setLoading(true);
    try { const r = await get<MessageSearchResult>(`${url}&before=${current.nextBefore}`); setResult(prev => prev === current ? { ...r, messages: [...current.messages, ...r.messages] } : prev); }
    catch (e) { if (version.current === requestVersion) toastError(e); }
    finally { if (version.current === requestVersion) { moreBusy.current = false; setLoading(false); } }
  }
  return <div className="chat-search-panel"><header className="chat-head search-head"><button className="icon-btn" onClick={onClose} aria-label={t.common.back}><ArrowLeft /></button><div className="search-box"><Search size={18} /><input autoFocus value={q} aria-label={t.search.inChat} placeholder={t.search.inChat} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') onClose(); }} />{q && <button className="icon-btn" aria-label={t.common.clear} onClick={e => { setQ(''); e.currentTarget.parentElement?.querySelector('input')?.focus(); }}><X size={18} /></button>}</div></header>
    <SearchFilters value={filters} onChange={setFilters} people={members?.map(m => m.user)} />
    <div ref={resultsRef} className="chat-search-results" aria-busy={loading}>{result?.messages.map(m => <button key={m.id} onClick={() => onJump(m)}><SearchExcerpt message={m} query={q} /><small>{new Date(m.createdAt).toLocaleString(t.locale, { dateStyle: 'short', timeStyle: 'short' })}{m.threadId ? ` · ${t.comments.title(0)}` : ''}</small></button>)}
    {loading && <Spinner />}{error && <button className="btn text" onClick={() => setRetry(n => n + 1)}>{t.search.retry}</button>}{result?.incomplete && <small className="muted-text">{t.enhance.partial}</small>}{result?.hasMore && <button className="btn text" disabled={loading} onClick={() => void more()}>{t.enhance.continueSearch}</button>}{result && !result.messages.length && !result.hasMore && <small className="muted-text">{t.common.nothingFound}</small>}</div>
  </div>;
}
