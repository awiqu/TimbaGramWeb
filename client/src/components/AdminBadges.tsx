import type { AdminBadgeDTO } from '@timba/shared';
import { BADGE_TITLE_MAX } from '@timba/shared';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { badgeUrl, del, get, patch, post, put } from '../lib/api';
import { toast, toastError } from '../store';
import { t } from '../strings';
import { Confirm, Spinner } from './ui';

/** Admin panel → Значки: the pictures that stand left of a name. They are given to people in their profile. */
export default function AdminBadges() {
  const [list, setList] = useState<AdminBadgeDTO[] | null>(null);
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState<AdminBadgeDTO | null>(null);
  const pick = useRef<HTMLInputElement>(null);

  const load = () => get<AdminBadgeDTO[]>('/api/admin/badges').then(setList).catch(toastError);
  useEffect(() => {
    void load();
  }, []);

  // a preview of the chosen picture; freed when it changes
  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function create() {
    if (!file || !title.trim()) return;
    setBusy(true);
    try {
      const fd = new FormData();
      // the title goes before the file: the server reads it from the form fields
      fd.append('title', title.trim());
      fd.append('file', file, file.name);
      await post('/api/admin/badges', fd);
      setTitle('');
      setFile(null);
      toast(t.awards.badgeCreated);
      await load();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  async function change(fn: () => Promise<unknown>, done: string) {
    try {
      await fn();
      toast(done);
      await load();
    } catch (e) {
      toastError(e);
    }
  }

  if (!list) return <Spinner />;
  return (
    <div className="admin-badges" data-anchor="badges">
      <div className="settings-caption">{t.awards.badgeNew}</div>
      <p className="muted-text">{t.awards.badgesHint}</p>
      <div className="admin-badge-form">
        {preview ? <img className="badge-preview" src={preview} alt="" /> : null}
        <label className="field">
          <span>{t.awards.badgeName}</span>
          <input value={title} maxLength={BADGE_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button className="btn small" onClick={() => pick.current?.click()}>
          <ImagePlus size={16} /> {file ? t.awards.badgePicked : t.awards.badgePick}
        </button>
        <button className="btn small primary" disabled={busy || !file || !title.trim()} onClick={() => void create()}>
          {t.awards.badgeCreate}
        </button>
      </div>

      {!list.length && <div className="list-hint">{t.awards.badgesNone}</div>}
      {list.map((b) => (
        <BadgeCard key={`${b.id}:${b.v}:${b.title}`} badge={b} onChange={change} onRemove={() => setRemove(b)} />
      ))}

      {remove && (
        <Confirm
          title={t.awards.badgeDeleteTitle(remove.title)}
          text={t.awards.badgeDeleteText(remove.holders)}
          confirmLabel={t.awards.badgeDelete}
          danger
          onClose={() => setRemove(null)}
          onConfirm={() => change(() => del(`/api/admin/badges/${remove.id}`), t.awards.badgeDeleted)}
        />
      )}
    </div>
  );
}

function BadgeCard({
  badge,
  onChange,
  onRemove,
}: {
  badge: AdminBadgeDTO;
  onChange: (fn: () => Promise<unknown>, done: string) => Promise<void>;
  onRemove: () => void;
}) {
  const [name, setName] = useState(badge.title);
  const file = useRef<HTMLInputElement>(null);
  const dirty = name.trim() !== badge.title && !!name.trim();

  return (
    <div className="admin-badge-card">
      <img className="badge-preview" src={badgeUrl(badge)} alt="" />
      <div className="badge-body">
        <label className="field">
          <input value={name} maxLength={BADGE_TITLE_MAX} onChange={(e) => setName(e.target.value)} aria-label={t.awards.badgeRename} />
        </label>
        <small className="muted-text">{t.awards.badgeHolders(badge.holders)}</small>
      </div>
      <div className="badge-actions">
        {dirty && (
          <button
            className="btn small primary"
            onClick={() => void onChange(() => patch(`/api/admin/badges/${badge.id}`, { title: name.trim() }), t.awards.badgeSaved)}
          >
            {t.awards.badgeRename}
          </button>
        )}
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const fd = new FormData();
            fd.append('file', f, f.name);
            void onChange(() => put(`/api/admin/badges/${badge.id}/image`, fd), t.awards.badgeSaved);
          }}
        />
        <button className="icon-btn" onClick={() => file.current?.click()} title={t.awards.badgeReplace} aria-label={t.awards.badgeReplace}>
          <ImagePlus size={18} />
        </button>
        <button className="icon-btn danger" onClick={onRemove} title={t.awards.badgeDelete} aria-label={t.awards.badgeDelete}>
          <Trash2 size={18} />
        </button>
      </div>
    </div>
  );
}
