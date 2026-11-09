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
export function SearchFilters({ value, onChange, people }: { value: SearchFilterValues; onChange: (value: SearchFilterValues) => void; people?: UserDTO[] }) {
  const known = useStore(s => s.users);
  const [authorQuery, setAuthorQuery] = useState('');
  const [found, setFound] = useState<UserDTO[]>([]);
  useEffect(() => {
    if (people || !authorQuery.trim()) return;
    let stale = false; const timer = setTimeout(() => {
      get<{ users: UserDTO[] }>(`/api/search?q=${encodeURIComponent(authorQuery.trim())}`).then(r => { if (!stale) setFound(prev => [...new Map([...prev, ...r.users].map(u => [u.id,u])).values()]); }).catch(() => {});
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [authorQuery, people]);
  const authors = people ?? [...new Map([...Object.values(known), ...found].map(u => [u.id,u])).values()];
  const count = Object.values(value).filter(Boolean).length;
  return <details className="search-filter-panel"><summary>{t.enhance.filters}{count > 0 && <span>{count}</span>}</summary>
  <div className="search-filters">
    <label><span>{t.search.fromMember}</span>{!people && <input placeholder={t.enhance.findAuthor} aria-label={t.enhance.findAuthor} value={authorQuery} onChange={e => setAuthorQuery(e.target.value)} />}<select value={value.from} onChange={e => onChange({ ...value, from: e.target.value })}><option value="">{t.search.anyMember}</option>{authors.map(u => <option value={u.id} key={u.id}>{fullName(u)}</option>)}</select></label>
    <label>{t.enhance.kind}<select value={value.kind} onChange={e => onChange({ ...value, kind: e.target.value })}><option value="">{t.enhance.allTypes}</option>{(['photo','video','file','voice','round','link'] as const).map(k => <option value={k} key={k}>{t.enhance[k]}</option>)}</select></label>
    <label>{t.enhance.since}<input type="date" value={value.since} max={value.until || undefined} onChange={e => onChange({ ...value, since: e.target.value })} /></label>
    <label>{t.enhance.until}<input type="date" value={value.until} min={value.since || undefined} onChange={e => onChange({ ...value, until: e.target.value })} /></label>
  </div>{count > 0 && <button className="btn text small filter-reset" onClick={() => { onChange(emptyFilters); setAuthorQuery(''); }}>{t.enhance.resetFilters}</button>}</details>;
}
