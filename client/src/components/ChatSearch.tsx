import type { MemberDTO, MessageDTO, MessageSearchResult } from '@timba/shared';
import { ArrowLeft, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { get } from '../lib/api';
import { messagePreview } from '../lib/format';
import { toastError } from '../store';
import { Spinner } from './ui';
import { t } from '../strings';
import { emptyFilters, filterParams, SearchFilters } from './SearchFilters';

export default function ChatSearch({ chatId, initialQuery = '', byAuthor = false, onClose, onJump, onQuery }: {
  chatId: number; initialQuery?: string; byAuthor?: boolean; onClose: () => void;
  onJump: (message: MessageDTO) => void; onQuery: (q: string) => void; onDate: (ts: number) => void;
}) {
  const [q, setQ] = useState(initialQuery), [filters, setFilters] = useState(emptyFilters);
  const [members, setMembers] = useState<MemberDTO[]>();
  const [result, setResult] = useState<MessageSearchResult | null>(null), [loading, setLoading] = useState(false);
  const params = filterParams(filters);
  const url = `/api/chats/${chatId}/search?q=${encodeURIComponent(q.trim())}&${params}`;
  useEffect(() => {
    if (byAuthor) void get<MemberDTO[]>(`/api/chats/${chatId}/members`).then(setMembers).catch(() => {});
  }, [chatId, byAuthor]);
  useEffect(() => {
    onQuery(q.trim()); let stale = false; setResult(null); setLoading(true);
    const timer = setTimeout(() => get<MessageSearchResult>(url).then(r => { if (!stale) setResult(r); }).catch(e => { if (!stale) toastError(e); }).finally(() => { if (!stale) setLoading(false); }), 300);
    return () => { stale = true; clearTimeout(timer); };
  }, [url]);
  async function more() {
    if (!result?.hasMore || loading) return;
    const current = result; setLoading(true);
    try { const r = await get<MessageSearchResult>(`${url}&before=${current.nextBefore}`); setResult(prev => prev === current ? { ...r, messages: [...current.messages, ...r.messages] } : prev); }
    catch (e) { toastError(e); } finally { setLoading(false); }
  }
  return <div className="chat-search-panel"><header className="chat-head search-head"><button className="icon-btn" onClick={onClose} aria-label={t.common.back}><ArrowLeft /></button><div className="search-box"><Search size={18} /><input autoFocus value={q} placeholder={t.search.inChat} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') onClose(); }} /></div></header>
    <SearchFilters value={filters} onChange={setFilters} people={members?.map(m => m.user)} />
    <div className="chat-search-results">{result?.messages.map(m => <button key={m.id} onClick={() => onJump(m)}><span>{messagePreview(m) || t.enhance.result}</span><small>{new Date(m.createdAt).toLocaleDateString(t.locale)}{m.threadId ? ` · ${t.comments.title(0)}` : ''}</small></button>)}
    {loading && <Spinner />}{result?.incomplete && <small className="muted-text">{t.enhance.partial}</small>}{result?.hasMore && <button className="btn text" disabled={loading} onClick={() => void more()}>{t.enhance.continueSearch}</button>}{result && !result.messages.length && !result.hasMore && <small className="muted-text">{t.common.nothingFound}</small>}</div>
  </div>;
}
