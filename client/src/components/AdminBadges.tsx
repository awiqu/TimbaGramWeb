import type { AdminBadgeDTO } from '@timba/shared';
import { BADGE_TITLE_MAX, TAG_COLORS } from '@timba/shared';
import { ImagePlus, Shapes, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { badgeUrl, del, get, patch, post, put } from '../lib/api';
import { BADGE_ICONS, BadgeGlyph, type BadgeStyle, badgeSvg } from '../lib/badgeIcons';
import { toast, toastError } from '../store';
import { t } from '../strings';
import { Confirm, Spinner } from './ui';

/** Admin panel → Значки: the pictures that stand left of a name. They are given to people in their profile. */
export default function AdminBadges() {
  const [list, setList] = useState<AdminBadgeDTO[] | null>(null);
  const [remove, setRemove] = useState<AdminBadgeDTO | null>(null);

  const load = () => get<AdminBadgeDTO[]>('/api/admin/badges').then(setList).catch(toastError);
  useEffect(() => {
    void load();
  }, []);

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
      <BadgeCreator onCreated={load} />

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

type Mode = 'image' | 'icon';

/** A new badge: the admin's own picture, or one of the built-in vector icons in a colour of choice. */
function BadgeCreator({ onCreated }: { onCreated: () => Promise<void> }) {
  const [mode, setMode] = useState<Mode>('image');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [icon, setIcon] = useState<string | null>(null);
  const [color, setColor] = useState(TAG_COLORS[3]!.color);
  const [style, setStyle] = useState<BadgeStyle>('plate');
  const [busy, setBusy] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const customColor = !TAG_COLORS.some((c) => c.color === color);

  // a preview of the chosen picture; freed when it changes
  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  /** the icon's name becomes the title while the admin has not typed their own */
  function chooseIcon(id: string) {
    const prev = icon ? t.awards.icons[icon] : '';
    setIcon(id);
    if (!title.trim() || title === prev) setTitle(t.awards.icons[id] ?? '');
  }

  const ready = !!title.trim() && (mode === 'icon' ? !!icon : !!file);

  async function create() {
    if (!ready) return;
    setBusy(true);
    try {
      const upload = mode === 'icon' ? new File([badgeSvg(icon!, color, style)], `${icon}.svg`, { type: 'image/svg+xml' }) : file!;
      const fd = new FormData();
      // the title goes before the file: the server reads it from the form fields
      fd.append('title', title.trim());
      fd.append('file', upload, upload.name);
      await post('/api/admin/badges', fd);
      setTitle('');
      setFile(null);
      setIcon(null);
      toast(t.awards.badgeCreated);
      await onCreated();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-badge-create">
      <div className="pill-row">
        <button className={`pill${mode === 'image' ? ' on' : ''}`} onClick={() => setMode('image')}>
          <ImagePlus size={14} /> {t.awards.badgeTabImage}
        </button>
        <button className={`pill${mode === 'icon' ? ' on' : ''}`} onClick={() => setMode('icon')}>
          <Shapes size={14} /> {t.awards.badgeTabIcon}
        </button>
      </div>

      {mode === 'icon' && (
        <>
          <small className="muted-text">{t.awards.badgeIconsHint}</small>
          <div className="badge-icons" role="listbox" aria-label={t.awards.badgeTabIcon}>
            {Object.entries(BADGE_ICONS).map(([id, Icon]) => (
              <button
                key={id}
                type="button"
                role="option"
                aria-selected={icon === id}
                className={`badge-icon${icon === id ? ' on' : ''}`}
                title={t.awards.icons[id]}
                aria-label={t.awards.icons[id]}
                onClick={() => chooseIcon(id)}
              >
                <Icon size={20} />
              </button>
            ))}
          </div>
          <div className="badge-icon-opts">
            <div className="pill-row">
              <small className="muted-text">{t.awards.badgeIconStyle}</small>
              <button className={`pill${style === 'plate' ? ' on' : ''}`} onClick={() => setStyle('plate')}>
                {t.awards.badgeStylePlate}
              </button>
              <button className={`pill${style === 'glyph' ? ' on' : ''}`} onClick={() => setStyle('glyph')}>
                {t.awards.badgeStyleGlyph}
              </button>
            </div>
            <div className="tag-colors" aria-label={t.awards.badgeIconColor}>
              {TAG_COLORS.map((c) => (
                <button
                  key={c.color}
                  type="button"
                  className={`tag-color${color === c.color ? ' on' : ''}`}
                  style={{ background: c.color }}
                  title={c.name}
                  aria-label={c.name}
                  onClick={() => setColor(c.color)}
                />
              ))}
              <input
                type="color"
                className={`tag-color-custom${customColor ? ' on' : ''}`}
                value={color}
                style={customColor ? { background: color } : undefined}
                title={t.awards.badgeIconCustomColor}
                aria-label={t.awards.badgeIconCustomColor}
                onChange={(e) => setColor(e.target.value)}
              />
            </div>
          </div>
        </>
      )}

      <div className="admin-badge-form">
        {mode === 'icon' && icon ? (
          <BadgeGlyph icon={icon} color={color} style={style} size={40} />
        ) : mode === 'image' && preview ? (
          <img className="badge-preview" src={preview} alt="" />
        ) : null}
        <label className="field">
          <span>{t.awards.badgeName}</span>
          <input value={title} maxLength={BADGE_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
        </label>
        {mode === 'image' && (
          <>
            <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <button className="btn small" onClick={() => pick.current?.click()}>
              <ImagePlus size={16} /> {file ? t.awards.badgePicked : t.awards.badgePick}
            </button>
          </>
        )}
        <button className="btn small primary" disabled={busy || !ready} onClick={() => void create()}>
          {t.awards.badgeCreate}
        </button>
      </div>
      {mode === 'icon' && icon && (
        <div className="badge-sample">
          <small className="muted-text">{t.awards.badgePreview}</small>
          <span className="badge-sample-name">
            <BadgeGlyph icon={icon} color={color} style={style} size={18} />
            {t.awards.badgeSampleName}
          </span>
        </div>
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
