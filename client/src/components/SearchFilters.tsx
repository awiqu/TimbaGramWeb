import { useEffect, useState } from 'react';
import { get } from '../lib/api';
import type { UserDTO } from '@timba/shared';
import { fullName } from '../lib/format';
import { useStore } from '../store';
import { t } from '../strings';
export interface SearchFilterValues { from: string; since: string; until: string; kind: string }
export const emptyFilters: SearchFilterValues = { from: '', since: '', until: '', kind: '' };
export function filterParams(f: SearchFilterValues) {
  const p = new URLSearchParams(); if (f.from) p.set('from', f.from); if (f.kind) p.set('kind', f.kind);
  if (f.since) p.set('since', String(new Date(f.since+'T00:00:00').getTime()));
  if (f.until) { const d = new Date(f.until+'T00:00:00'); d.setDate(d.getDate()+1); p.set('until', String(d.getTime())); }
  return p.toString();
}
function localDay(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function SearchFilters({ value, onChange, people }: { value: SearchFilterValues; onChange: (value: SearchFilterValues) => void; people?: UserDTO[] }) {
  const known = useStore(s => s.users);
  const [authorQuery, setAuthorQuery] = useState('');
  const [found, setFound] = useState<UserDTO[]>([]);
  const [selected, setSelected] = useState<UserDTO>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const term = authorQuery.trim().toLowerCase().replace(/^@/, '');
  const remote = !people && !!term;
  useEffect(() => {
    setFailed(false);
    setFound([]);
    if (!remote) return;
    let stale = false;
    const timer = setTimeout(() => {
      get<{ users: UserDTO[] }>(`/api/search?q=${encodeURIComponent(term)}`)
        .then(r => { if (!stale) setFound(r.users); })
        .catch(() => { if (!stale) setFailed(true); });
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [term, remote, retry]);

  const candidates = people ?? Object.values(known);
  const matches = term ? candidates.filter(u =>
    `${fullName(u)} ${u.username}`.toLowerCase().includes(term)) : candidates;
  const keep = selected && String(selected.id) === value.from ? [selected] : [];
  const authors = [...new Map([...keep, ...matches, ...(remote ? found : [])].map(u => [u.id, u])).values()];
  const count = Object.values(value).filter(Boolean).length;
  return <details className="search-filter-panel"><summary>{t.enhance.filters}{count > 0 && <span>{count}</span>}</summary>
  <div className="search-filters">
    <div className="author-fields">
      <span>{t.search.fromMember}</span>
      <input placeholder={t.enhance.findAuthor} aria-label={t.enhance.findAuthor}
        value={authorQuery} onChange={e => setAuthorQuery(e.target.value)} />
      <select aria-label={t.search.fromMember} value={value.from} onChange={e => {
        const from = e.target.value;
        setSelected(authors.find(u => String(u.id) === from));
        onChange({ ...value, from });
      }}>
        <option value="">{t.search.anyMember}</option>
        {authors.map(u => <option value={u.id} key={u.id}>{fullName(u)}</option>)}
      </select>
      {failed && <button className="btn text" onClick={() => setRetry(n => n + 1)}>
        {t.search.authorFailed} · {t.search.retry}
      </button>}
    </div>
    <div className="search-periods">
      {([['today', 1], ['week', 7], ['month', 30]] as const).map(([key, days]) => {
        const date = new Date();
        const until = localDay(date);
        date.setDate(date.getDate() - days + 1);
        const since = localDay(date);
        const active = since === value.since && until === value.until;
        return <button key={key} type="button" aria-pressed={active}
          onClick={() => onChange({ ...value, since: active ? '' : since, until: active ? '' : until })}>
          {t.search[key]}
        </button>;
      })}
    </div>
    <label>{t.enhance.kind}<select value={value.kind} onChange={e => onChange({ ...value, kind: e.target.value })}><option value="">{t.enhance.allTypes}</option>{(['photo','video','file','voice','round','link'] as const).map(k => <option value={k} key={k}>{t.enhance[k]}</option>)}</select></label>
    <label>{t.enhance.since}<input type="date" value={value.since} max={value.until || undefined} onChange={e => onChange({ ...value, since: e.target.value })} /></label>
    <label>{t.enhance.until}<input type="date" value={value.until} min={value.since || undefined} onChange={e => onChange({ ...value, until: e.target.value })} /></label>
  </div>{(count > 0 || authorQuery) && <button className="btn text small filter-reset" onClick={() => { onChange(emptyFilters); setAuthorQuery(''); setSelected(undefined); }}>{t.enhance.resetFilters}</button>}</details>;
}
