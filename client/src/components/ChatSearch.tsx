import type { MemberDTO, MessageSearchResult } from '@timba/shared';
import { ArrowLeft, CalendarDays, ChevronDown, ChevronUp, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { get } from '../lib/api';
import { toastError } from '../store';
import { fullName } from '../lib/format';
import { Spinner } from './ui';
import { t } from '../strings';

/**
 * Search bar in the chat header, like Telegram: results go from newest to oldest,
 * ↑ moves to an older match, ↓ to a newer one; the calendar jumps to a date.
 */
export default function ChatSearch({
  chatId,
  initialQuery = '',
  byAuthor = false,
  onClose,
  onJump,
  onQuery,
  onDate,
}: {
  chatId: number;
  initialQuery?: string;
  /** a group: the results can be narrowed to one member */
  byAuthor?: boolean;
  onClose: () => void;
  onJump: (messageId: number) => void;
  onQuery: (q: string) => void;
  onDate: (ts: number) => void;
}) {
  const [q, setQ] = useState(initialQuery);
  const [ids, setIds] = useState<number[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const dateRef = useRef<HTMLInputElement>(null);
  const [members, setMembers] = useState<MemberDTO[] | null>(null);
  const [from, setFrom] = useState(0);
  const fromParam = from ? `&from=${from}` : '';

  useEffect(() => {
    const query = q.trim();
    onQuery(query);
    if (!query && !from) {
      setIds(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    // an answer to an older query is dropped
    let stale = false;
    const timer = setTimeout(() => {
      get<MessageSearchResult>(`/api/chats/${chatId}/search?q=${encodeURIComponent(query)}${fromParam}`)
        .then((r) => {
          if (stale) return;
          setIds(r.messages.map((m) => m.id));
          setHasMore(r.hasMore);
          setIndex(0);
          if (r.messages[0]) onJump(r.messages[0].id);
        })
        .catch((e) => !stale && toastError(e))
        .finally(() => !stale && setLoading(false));
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, chatId, from]);

  // the member list is fetched when the search opens in a group
  useEffect(() => {
    if (!byAuthor) return;
    get<MemberDTO[]>(`/api/chats/${chatId}/members`).then(setMembers).catch(() => {});
  }, [byAuthor, chatId]);

  async function go(delta: number) {
    if (!ids?.length) return;
    let list = ids;
    const next = index + delta;
    if (next >= list.length && hasMore) {
      const r = await get<MessageSearchResult>(
        `/api/chats/${chatId}/search?q=${encodeURIComponent(q.trim())}&before=${list[list.length - 1]}${fromParam}`,
      ).catch(() => null);
      if (r) {
        list = [...list, ...r.messages.map((m) => m.id)];
        setIds(list);
        setHasMore(r.hasMore);
      }
    }
    if (next < 0 || next >= list.length) return;
    setIndex(next);
    onJump(list[next]!);
  }

  return (
    <header className="chat-head search-head">
      <button className="icon-btn" onClick={onClose} aria-label={t.common.back}>
        <ArrowLeft size={22} />
      </button>
      <div className="search-box">
        <Search size={18} />
        <input
          autoFocus
          value={q}
          placeholder={t.search.inChat}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void go(e.shiftKey ? -1 : 1);
            else if (e.key === 'Escape') onClose();
          }}
        />
      </div>
      {byAuthor && members && (
        <select className="search-from" value={from} onChange={(e) => setFrom(Number(e.target.value))} aria-label={t.search.fromMember}>
          <option value={0}>{t.search.anyMember}</option>
          {members.map((m) => (
            <option key={m.user.id} value={m.user.id}>
              {fullName(m.user)}
            </option>
          ))}
        </select>
      )}
      <span className="search-count">
        {loading ? <Spinner size={16} /> : ids ? (ids.length ? t.search.counter(index + 1, ids.length, hasMore) : t.search.none) : ''}
      </span>
      <button className="icon-btn" disabled={!ids?.length || (index >= ids.length - 1 && !hasMore)} onClick={() => void go(1)} aria-label={t.search.older}>
        <ChevronUp size={22} />
      </button>
      <button className="icon-btn" disabled={!ids || index <= 0} onClick={() => void go(-1)} aria-label={t.search.newer}>
        <ChevronDown size={22} />
      </button>
      <button
        className="icon-btn"
        aria-label={t.search.toDate}
        onClick={() => {
          const el = dateRef.current;
          if (!el) return;
          try {
            el.showPicker();
          } catch {
            el.click();
          }
        }}
      >
        <CalendarDays size={21} />
      </button>
      <input
        ref={dateRef}
        type="date"
        className="hidden-date"
        max={new Date().toISOString().slice(0, 10)}
        onChange={(e) => {
          if (!e.target.value) return;
          const [y, m, d] = e.target.value.split('-').map(Number);
          onDate(new Date(y!, m! - 1, d!).getTime());
          e.target.value = '';
        }}
      />
    </header>
  );
}
