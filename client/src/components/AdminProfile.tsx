import type { AdminBadgeDTO, AdminUserDetail, ProfileExtras } from '@timba/shared';
import { AWARD_CAPTION_MAX, AWARD_DEGREES, TAGS_MAX, TAG_COLORS, TAG_TEXT_MAX } from '@timba/shared';
import { Medal, Tag, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { badgeUrl, del, get, post } from '../lib/api';
import { toast, toastError } from '../store';
import { t } from '../strings';
import { AwardMedal, AwardRow, TagChip } from './Awards';

const dayValue = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** noon of the chosen day: any time zone shows the same date */
const dayNoon = (v: string) => {
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y!, m! - 1, d!, 12).getTime();
};

/**
 * The admin's tools for one profile: the badge left of the name, coloured captions under it and awards.
 * Every change is saved at once and the profile reloads.
 */
export function AdminProfile({ user, onChanged }: { user: AdminUserDetail; onChanged: () => void }) {
  const [badges, setBadges] = useState<AdminBadgeDTO[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get<AdminBadgeDTO[]>('/api/admin/badges').then(setBadges).catch(toastError);
  }, []);

  /** runs one change; `done` is the toast */
  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast(done);
      onChanged();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  const setBadge = (badgeId: number | null) =>
    run(() => post(`/api/admin/users/${user.id}/badge`, { badgeId }), badgeId ? t.awards.adminBadgeGiven : t.awards.adminBadgeTaken);

  return (
    <div className="admin-profile">
      <div className="admin-profile-title">
        <Medal size={20} /> {t.awards.adminBadge}
      </div>
      {badges && !badges.length ? (
        <small className="muted-text">{t.awards.adminBadgeNoCatalog}</small>
      ) : (
        <div className="pill-row">
          <button className={`pill${!user.badge ? ' on' : ''}`} disabled={busy} onClick={() => user.badge && void setBadge(null)}>
            {t.awards.adminBadgeNone}
          </button>
          {badges?.map((b) => (
            <button
              key={b.id}
              className={`pill${user.badge?.id === b.id ? ' on' : ''}`}
              disabled={busy}
              onClick={() => user.badge?.id !== b.id && void setBadge(b.id)}
            >
              <img className="user-badge" src={badgeUrl(b)} alt="" />
              {b.title}
            </button>
          ))}
        </div>
      )}

      <div className="admin-profile-sep" />
      <TagsEditor user={user} busy={busy} run={run} />

      <div className="admin-profile-sep" />
      <AwardsEditor user={user} busy={busy} run={run} />
    </div>
  );
}

type Run = (fn: () => Promise<unknown>, done: string) => Promise<void>;

function TagsEditor({ user, busy, run }: { user: ProfileExtras & { id: number }; busy: boolean; run: Run }) {
  const [text, setText] = useState('');
  const [color, setColor] = useState(TAG_COLORS[0]!.color);
  const full = user.tags.length >= TAGS_MAX;
  const custom = !TAG_COLORS.some((c) => c.color === color);

  return (
    <>
      <div className="admin-profile-title">
        <Tag size={20} /> {t.awards.adminTags}
      </div>
      <small className="muted-text">{t.awards.adminTagsHint}</small>
      {user.tags.length ? (
        <div className="profile-tags start">
          {user.tags.map((tag) => (
            <TagChip
              key={tag.id}
              tag={tag}
              onRemove={() => void run(() => del(`/api/admin/users/${user.id}/tags/${tag.id}`), t.awards.adminTagRemoved)}
            />
          ))}
        </div>
      ) : (
        <small className="muted-text">{t.awards.adminTagsNone}</small>
      )}
      {!full && (
        <>
          <div className="admin-tag-form">
            <label className="field">
              <input value={text} maxLength={TAG_TEXT_MAX} placeholder={t.awards.adminTagText} onChange={(e) => setText(e.target.value)} />
            </label>
            {text.trim() && <TagChip tag={{ text: text.trim(), color }} />}
          </div>
          <div className="tag-colors" aria-label={t.awards.adminTagColor}>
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
              className={`tag-color-custom${custom ? ' on' : ''}`}
              value={color}
              style={custom ? { background: color } : undefined}
              title={t.awards.adminTagCustomColor}
              aria-label={t.awards.adminTagCustomColor}
              onChange={(e) => setColor(e.target.value)}
            />
          </div>
          <button
            className="btn small primary"
            style={{ alignSelf: 'flex-start' }}
            disabled={busy || !text.trim()}
            onClick={() =>
              void run(async () => {
                await post(`/api/admin/users/${user.id}/tags`, { text: text.trim(), color });
                setText('');
              }, t.awards.adminTagAdded)
            }
          >
            {t.awards.adminTagAdd}
          </button>
        </>
      )}
    </>
  );
}

function AwardsEditor({ user, busy, run }: { user: ProfileExtras & { id: number }; busy: boolean; run: Run }) {
  const [degree, setDegree] = useState(8);
  const [caption, setCaption] = useState('');
  const [day, setDay] = useState(() => dayValue(Date.now()));
  // from the simplest (8) up to the best (1)
  const degrees = [...AWARD_DEGREES].reverse();
  const today = dayValue(Date.now());

  return (
    <>
      <div className="admin-profile-title">
        <Medal size={20} /> {t.awards.adminAwards}
      </div>
      <small className="muted-text">{t.awards.adminAwardsHint}</small>
      {user.awards.length ? (
        <div>
          {user.awards.map((a) => (
            <AwardRow
              key={a.id}
              award={a}
              action={
                <button
                  className="icon-btn danger"
                  disabled={busy}
                  onClick={() => void run(() => del(`/api/admin/users/${user.id}/awards/${a.id}`), t.awards.adminAwardRemoved)}
                  aria-label={t.awards.adminRemove}
                  title={t.awards.adminRemove}
                >
                  <Trash2 size={18} />
                </button>
              }
            />
          ))}
        </div>
      ) : (
        <small className="muted-text">{t.awards.adminAwardsNone}</small>
      )}

      <small className="muted-text">{t.awards.adminAwardDegree}</small>
      <div className="degree-picker">
        {degrees.map((d) => (
          <button
            key={d.degree}
            type="button"
            className={`degree-pick${degree === d.degree ? ' on' : ''}`}
            onClick={() => setDegree(d.degree)}
          >
            <AwardMedal degree={d.degree} size={40} />
            <b>{d.degree}</b>
            <small>{d.name}</small>
          </button>
        ))}
      </div>
      <div className="admin-award-form">
        <label className="field">
          <span>{t.awards.adminAwardCaption}</span>
          <input
            value={caption}
            maxLength={AWARD_CAPTION_MAX}
            placeholder={t.awards.adminAwardCaptionPlaceholder}
            onChange={(e) => setCaption(e.target.value)}
          />
        </label>
        <label className="field narrow">
          <span>{t.awards.adminAwardDate}</span>
          <input type="date" value={day} max={today} onChange={(e) => setDay(e.target.value || today)} />
        </label>
      </div>
      <button
        className="btn small primary"
        style={{ alignSelf: 'flex-start' }}
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await post(`/api/admin/users/${user.id}/awards`, {
              degree,
              caption: caption.trim(),
              ...(day !== today ? { awardedAt: dayNoon(day) } : {}),
            });
            setCaption('');
          }, t.awards.adminAwardGiven)
        }
      >
        {t.awards.adminAwardGive}
      </button>
    </>
  );
}
