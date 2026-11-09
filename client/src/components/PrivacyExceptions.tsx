import type { MeDTO, PrivacyField, UserDTO } from '@timba/shared';
import { useEffect, useState } from 'react';
import { get, put } from '../lib/api';
import { fullName } from '../lib/format';
import { setMe, toastError, useStore } from '../store';
import { t } from '../strings';
import { Modal, Spinner } from './ui';

export function PrivacyExceptions({ field }: { field: PrivacyField }) {
  const me = useStore(s => s.me)!; const [open, setOpen] = useState<'allow' | 'deny' | null>(null);
  const [query, setQuery] = useState(''); const [users, setUsers] = useState<UserDTO[]>([]); const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!open) return;
    let stale = false; setLoading(true);
    const timer = setTimeout(() => {
      const url = query.trim() ? `/api/search?q=${encodeURIComponent(query)}` : '/api/contacts';
      get<UserDTO[] | { users: UserDTO[] }>(url).then(r => { if (!stale) setUsers(Array.isArray(r) ? r : r.users); }).catch(toastError).finally(() => { if (!stale) setLoading(false); });
    }, 250);
    return () => { stale = true; clearTimeout(timer); };
  }, [open, query]);
  async function save() {
    if (!open) return; setBusy(true);
    try {
      const ex = me.privacy.exceptions?.[field] ?? { allow: [], deny: [] };
      const other = open === 'allow' ? 'deny' : 'allow';
      setMe(await put<MeDTO>('/api/me/privacy', { exceptions: { ...me.privacy.exceptions, [field]: { ...ex, [open]: selected, [other]: ex[other].filter(id => !selected.includes(id)) } } }));
      setOpen(null);
    } catch(e) { toastError(e); } finally { setBusy(false); }
  }
  return <div className="privacy-exceptions">{(['allow', 'deny'] as const).map(k => <button key={k} className="btn text small" onClick={() => { setSelected(me.privacy.exceptions?.[field]?.[k] ?? []); setOpen(k); setQuery(''); }}>{t.enhance[k]} · {me.privacy.exceptions?.[field]?.[k]?.length ?? 0}</button>)}
    {open && <Modal title={t.enhance[open]} onClose={() => setOpen(null)}><p className="muted-text">{t.enhance.exceptionsHint}</p>
      <input aria-label={t.sidebar.search} placeholder={t.sidebar.search} value={query} onChange={e => setQuery(e.target.value)} />
      {loading && <Spinner />}
      <div className="exception-list">{[...new Set([...selected, ...users.filter(u => u.id !== me.id).map(u => u.id)])].map(id => {
        const u = users.find(u => u.id === id) ?? useStore.getState().users[id];
        return <label key={id} className="check-row"><input type="checkbox" checked={selected.includes(id)} onChange={e => setSelected(prev => e.target.checked ? [...prev, id] : prev.filter(x => x !== id))} />{u ? `${fullName(u)} · @${u.username}` : `#${id}`}</label>;
      })}</div>
      <button className="btn primary block" disabled={busy} onClick={() => void save()}>{t.common.save}</button>
    </Modal>}
  </div>;
}
