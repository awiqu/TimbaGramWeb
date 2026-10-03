import type { AwardDTO, UserTagDTO } from '@timba/shared';
import { type AwardGlyph, awardDegree } from '@timba/shared';
import { type CSSProperties, type ReactNode, useId } from 'react';
import { t } from '../strings';

/** The picture inside the medal, drawn in a 24×24 box */
function Glyph({ glyph }: { glyph: AwardGlyph }): ReactNode {
  switch (glyph) {
    case 'crown':
      return <path d="M5 17 3 7l5 4 4-6 4 6 5-4-2 10Zm0 2h14v2H5Z" />;
    case 'star':
      return <path d="m12 2.5 2.9 6.1 6.6.9-4.8 4.6 1.2 6.6-5.9-3.2-5.9 3.2 1.2-6.6-4.8-4.6 6.6-.9Z" />;
    case 'gem':
      return <path d="M7 3h10l5 6-10 12L2 9Z" />;
    case 'shield':
      return <path d="m12 2 8 3v6c0 5-3.5 8.5-8 11-4.5-2.5-8-6-8-11V5Z" />;
    case 'bolt':
      return <path d="M13 2 4 14h7l-1 8 10-13h-7Z" />;
    case 'heart':
      return (
        <path d="m12 21.35-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54Z" />
      );
    case 'flower':
      return (
        <>
          <circle cx="12" cy="6.2" r="4" />
          <circle cx="17.8" cy="12" r="4" />
          <circle cx="12" cy="17.8" r="4" />
          <circle cx="6.2" cy="12" r="4" />
        </>
      );
    default:
      return <circle cx="12" cy="12" r="7" />;
  }
}

/**
 * The picture of an award degree: a medal on a ribbon. 1 is the best (a golden crown), 8 the simplest;
 * the colours and the sign in the middle come from AWARD_DEGREES.
 */
export function AwardMedal({ degree, size = 48 }: { degree: number; size?: number }) {
  const d = awardDegree(degree);
  const id = useId().replace(/:/g, '');
  const [light, dark] = d.colors;
  return (
    <svg
      viewBox="0 0 48 56"
      width={(size * 48) / 56}
      height={size}
      className="award-medal"
      role="img"
      aria-label={`${t.awards.degree(d.degree)}: ${d.name}`}
    >
      <defs>
        <linearGradient id={`m${id}`} x1="8" y1="14" x2="40" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={light} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <linearGradient id={`r${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={d.ribbon[0]} />
          <stop offset="1" stopColor={d.ribbon[1]} />
        </linearGradient>
      </defs>
      <path d="M9 1h12l11 24H20Z" fill={`url(#r${id})`} />
      <path d="M39 1H27L16 25h12Z" fill={`url(#r${id})`} opacity=".85" />
      <circle cx="24" cy="35" r="17" fill={`url(#m${id})`} stroke={dark} strokeWidth="1.2" />
      <circle cx="24" cy="35" r="13.2" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="1.2" />
      <circle cx="24" cy="35" r="10.6" fill={dark} fillOpacity=".92" />
      <g transform="translate(15.2 26.2) scale(.733)" fill="#fff">
        <Glyph glyph={d.glyph} />
      </g>
    </svg>
  );
}

const longDate = (ts: number) => new Date(ts).toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric' });

/** One award: the medal, "3 степень · Платиновый орден", the caption and the date it was given. */
export function AwardRow({ award, action }: { award: AwardDTO; action?: ReactNode }) {
  const d = awardDegree(award.degree);
  return (
    <div className="award-row">
      <AwardMedal degree={award.degree} size={54} />
      <div className="award-body">
        <b>{d.name}</b>
        <small>{t.awards.degree(d.degree)}</small>
        <span className="award-caption">{award.caption || t.awards.fromAdmin}</span>
        <small className="muted-text">{t.awards.receivedOn(longDate(award.awardedAt))}</small>
      </div>
      {action}
    </div>
  );
}

/** «Награды» in a profile: nothing when there are none; the best degree first. */
export function AwardsList({ awards }: { awards: AwardDTO[] | undefined }) {
  if (!awards?.length) return null;
  return (
    <div className="profile-awards">
      <div className="settings-caption">
        {t.awards.title} · {awards.length}
      </div>
      {awards.map((a) => (
        <AwardRow key={a.id} award={a} />
      ))}
    </div>
  );
}

/** One coloured caption; the colour is the admin's choice. */
export function TagChip({ tag, onRemove }: { tag: Pick<UserTagDTO, 'text' | 'color'>; onRemove?: () => void }) {
  return (
    <span className="profile-tag" style={{ '--tag': tag.color } as CSSProperties}>
      {tag.text}
      {onRemove && (
        <button type="button" className="profile-tag-x" onClick={onRemove} aria-label={t.awards.adminRemove}>
          ×
        </button>
      )}
    </span>
  );
}

/** The captions right under the name in a profile («Скам» in red, «Создатель ТимбаГрама» in green…). */
export function ProfileTags({ tags, align = 'center' }: { tags: UserTagDTO[] | undefined; align?: 'center' | 'start' }) {
  if (!tags?.length) return null;
  return (
    <div className={`profile-tags${align === 'start' ? ' start' : ''}`}>
      {tags.map((tag) => (
        <TagChip key={tag.id} tag={tag} />
      ))}
    </div>
  );
}
