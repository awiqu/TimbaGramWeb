import { type LabelDefault, type LabelOverrides, type LabelsDTO, LABEL_MAX, SERVER_LABEL_PREFIX } from '@timba/shared';
import { RefreshCw, RotateCcw, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { get, put } from '../lib/api';
import { applyLabels, clientLabelDefaults } from '../lib/labels';
import { toast, toastError } from '../store';
import { Confirm, Spinner } from './ui';
import { t } from '../strings';

type Scope = 'all' | 'client' | 'server' | 'changed';
const PAGE = 60;

/** section title from the first part of the key: `settings.aboutText` → «Настройки» */
function sectionOf(key: string) {
  const parts = key.split('.');
  const top = parts[0] === 'server' ? parts[1]! : parts[0]!;
  return t.admin.labelSections[top] ?? top;
}

const argList = (n: number) => Array.from({ length: n }, (_, i) => `{${i + 1}}`).join(', ');

/** Admin panel → «Надписи»: every text of the messenger, searchable, with the built-in one next to it. */
export default function AdminLabels() {
  const [data, setData] = useState<(LabelsDTO & { serverDefaults: LabelDefault[] }) | null>(null);
  const [draft, setDraft] = useState<Record<string, string | null>>({});
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [limit, setLimit] = useState(PAGE);
  const [confirm, setConfirm] = useState<'reload' | 'resetAll' | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get<LabelsDTO & { serverDefaults: LabelDefault[] }>('/api/admin/labels').then(setData).catch(toastError);
  }, []);
  useEffect(() => setLimit(PAGE), [query, scope]);

  const all = useMemo(() => [...clientLabelDefaults, ...(data?.serverDefaults ?? [])], [data]);
  const saved: LabelOverrides = data?.labels ?? {};
  const value = (d: LabelDefault) => (d.key in draft ? draft[d.key] : saved[d.key]) ?? d.text;
  const changed = (d: LabelDefault) => value(d) !== d.text;

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((d) => {
      const server = d.key.startsWith(SERVER_LABEL_PREFIX);
      if (scope === 'client' && server) return false;
      if (scope === 'server' && !server) return false;
      if (scope === 'changed' && !changed(d) && !(d.key in saved)) return false;
      if (!q) return true;
      return d.key.toLowerCase().includes(q) || d.text.toLowerCase().includes(q) || value(d).toLowerCase().includes(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, query, scope, data]);

  const pending = Object.keys(draft).length;

  function edit(d: LabelDefault, text: string) {
    setDraft((prev) => {
      const next = { ...prev };
      // back to what is saved: nothing to send
      if (text === (saved[d.key] ?? d.text)) delete next[d.key];
      else next[d.key] = text === d.text ? null : text;
      return next;
    });
  }

  function reset(d: LabelDefault) {
    setDraft((prev) => {
      const next = { ...prev };
      if (d.key in saved) next[d.key] = null;
      else delete next[d.key];
      return next;
    });
  }

  async function save(set: Record<string, string | null>, reload: boolean) {
    setBusy(true);
    try {
      const dto = await put<LabelsDTO>('/api/admin/labels', { set, reload });
      setData((prev) => (prev ? { ...prev, ...dto } : prev));
      setDraft({});
      // this tab shows the new texts after a reload; with `reload` the server restarts every tab, this one too
      applyLabels(dto);
      toast(reload ? t.admin.forceReloadDone : t.admin.labelsSaved);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <Spinner />;
  const shown = list.slice(0, limit);
  let lastSection = '';

  return (
    <div className="labels-tab">
      <div className="settings-caption">{t.admin.tabLabels}</div>
      <small className="muted-text labels-hint">{t.admin.labelsHint}</small>

      <div className="labels-tools">
        <label className="labels-search">
          <Search size={16} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.admin.labelsSearch} />
        </label>
        <div className="chip-select labels-scope">
          {(
            [
              ['all', t.admin.labelsAll],
              ['client', t.admin.labelsClient],
              ['server', t.admin.labelsServer],
              ['changed', `${t.admin.labelsChanged} (${Object.keys(saved).length})`],
            ] as [Scope, string][]
          ).map(([id, label]) => (
            <button key={id} className={scope === id ? 'on' : ''} onClick={() => setScope(id)}>
              {label}
            </button>
          ))}
        </div>
        <small className="muted-text">{t.admin.labelsCount(Math.min(limit, list.length), list.length)}</small>
      </div>

      {list.length === 0 && <div className="muted-text labels-empty">{t.admin.labelsNothing}</div>}
      {shown.map((d) => {
        const section = sectionOf(d.key);
        const head = section !== lastSection;
        lastSection = section;
        const v = value(d);
        const isChanged = changed(d);
        return (
          <div key={d.key}>
            {head && <div className="labels-section">{section}</div>}
            <div className={`label-row${isChanged ? ' changed' : ''}${d.key in draft ? ' dirty' : ''}`}>
              <div className="label-key">
                <code>{d.key}</code>
                {isChanged && <span className="label-badge">{t.admin.labelsModified}</span>}
              </div>
              <textarea
                value={v}
                rows={Math.min(8, Math.max(1, Math.ceil(v.length / 60), v.split('\n').length))}
                maxLength={LABEL_MAX}
                onChange={(e) => edit(d, e.target.value)}
              />
              {d.args > 0 && <small className="muted-text">{t.admin.labelsArgs(argList(d.args))}</small>}
              {isChanged && (
                <div className="label-default">
                  <small className="muted-text">
                    {t.admin.labelsDefault} {d.text}
                  </small>
                  <button className="btn text small" onClick={() => reset(d)}>
                    <RotateCcw size={13} /> {t.admin.labelsReset}
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}
      {list.length > limit && (
        <button className="btn small labels-more" onClick={() => setLimit(limit + PAGE * 2)}>
          {t.admin.labelsMore(list.length - limit)}
        </button>
      )}

      <div className="labels-bar">
        {pending > 0 && <span className="labels-pending">{t.admin.labelsUnsaved(pending)}</span>}
        <button className="btn small" disabled={!pending || busy} onClick={() => void save(draft, false)}>
          {t.admin.labelsSave}
        </button>
        <button className="btn small primary" disabled={busy} onClick={() => setConfirm('reload')}>
          <RefreshCw size={14} /> {pending ? t.admin.labelsSaveReload : t.admin.forceReload}
        </button>
        {Object.keys(saved).length > 0 && (
          <button className="btn small text danger" disabled={busy} onClick={() => setConfirm('resetAll')}>
            {t.admin.labelsResetAll}
          </button>
        )}
      </div>

      {confirm === 'reload' && (
        <Confirm
          title={t.admin.forceReloadTitle}
          text={t.admin.labelsReloadHint}
          confirmLabel={t.admin.forceReload}
          onClose={() => setConfirm(null)}
          onConfirm={() => void save(draft, true)}
        />
      )}
      {confirm === 'resetAll' && (
        <Confirm
          title={t.admin.labelsResetAllTitle}
          text={t.admin.labelsResetAllText}
          confirmLabel={t.admin.labelsResetAll}
          danger
          onClose={() => setConfirm(null)}
          onConfirm={() => void save(Object.fromEntries(Object.keys(saved).map((k) => [k, null])), false)}
        />
      )}
    </div>
  );
}
