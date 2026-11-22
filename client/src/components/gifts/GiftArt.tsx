import type { GiftCardDTO, GiftReleaseTerms } from '@timba/shared';
import { Coins, Pin } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { API_BASE } from '../../lib/api';
import { t } from '../../strings';

export const giftArtUrl = (path: string) => path.startsWith('/api/') ? API_BASE + path : path;

type Illustration = Pick<GiftCardDTO, 'title' | 'image' | 'traits' | 'number'> | Pick<GiftReleaseTerms, 'title' | 'image'>;

function GiftBackdrop({ traits }: { traits: GiftCardDTO['traits'] }) {
  if (!traits) return null;
  return <div className="gift-backdrop" aria-hidden="true">
    <img src={giftArtUrl(traits.background.image)} className="gift-background" alt="" />
    <img src={giftArtUrl(traits.pattern.image)} className="gift-pattern" alt="" />
  </div>;
}

export function GiftArt({ gift, layered = true }: { gift: Illustration; layered?: boolean }) {
  const traits = 'number' in gift ? gift.traits : null;
  return (
    <div className="gift-art">
      {layered && <GiftBackdrop traits={traits} />}
      <img src={giftArtUrl(traits?.model.image ?? gift.image)} className="gift-model" alt="" draggable={false} />
    </div>
  );
}

export function GiftHero({ gift, children, heading: Heading = 'h2', showModel = true }: { gift: Illustration; children?: ReactNode; heading?: 'h1' | 'h2'; showModel?: boolean }) {
  const traits = 'number' in gift ? gift.traits : null;
  return (
    <div className={`gift-hero${traits ? ' collectible' : ''}`}>
      <GiftBackdrop traits={traits} />
      <GiftArt gift={gift} layered={false} />
      <Heading>{gift.title}{'number' in gift && gift.number !== null && <small> #{gift.number.toLocaleString('ru-RU')}</small>}</Heading>
      {showModel && traits && <p>{traits.model.name}</p>}
      {children}
    </div>
  );
}

export function GiftPrice({ value }: { value: number }) {
  return <span className="gift-price"><Coins size={15} aria-hidden="true" />{t.gifts.coins(value)}</span>;
}

export function GiftTile({ gift, label, onClick, disabled, price, children, unavailable, onSale = gift.onSale }: {
  gift: Illustration & { pinned?: boolean; onSale?: boolean }; label?: string; onClick: () => void;
  disabled?: boolean; unavailable?: boolean; price?: number; children?: ReactNode; onSale?: boolean;
}) {
  const number = 'number' in gift ? gift.number : null;
  const traits = 'number' in gift ? gift.traits : null;
  const descriptionId = useId();
  return (
    <button type="button" className={`gift-tile${traits ? ' collectible' : ''}${unavailable ? ' unavailable' : ''}`} onClick={onClick} disabled={disabled}
      aria-label={label} aria-describedby={label ? `${descriptionId}${onSale ? ` ${descriptionId}-sale` : ''}` : undefined}>
      <GiftBackdrop traits={traits} />
      {gift.pinned && <span className="gift-pin" title={t.gifts.pinned}>
        <Pin size={13} role="img" aria-label={t.gifts.pinned} />
      </span>}
      {number !== null && <span className="gift-number">#{number.toLocaleString('ru-RU')}</span>}
      <GiftArt gift={gift} layered={false} />
      <span className="gift-tile-caption">
        <strong id={descriptionId}>{gift.title}</strong>
        {onSale && <span id={`${descriptionId}-sale`} className="gift-sale-ribbon">{t.gifts.onSale}</span>}
        {children}
        {price !== undefined && <GiftPrice value={price} />}
      </span>
    </button>
  );
}

export type GiftFact = readonly [label: string, value: ReactNode];

export function GiftFacts({ traits, rows = [], trailing = [] }: {
  traits?: GiftCardDTO['traits']; rows?: GiftFact[]; trailing?: GiftFact[];
}) {
  const attributes = traits ? (['model', 'pattern', 'background'] as const).map<GiftFact>(kind => [
    t.gifts[kind], <>{traits[kind].name} <span className="gift-rarity">{traits[kind].weight}%</span></>,
  ]) : [];
  const facts = [...rows, ...attributes, ...trailing];
  if (!facts.length) return null;
  return <dl className="gift-spec">
    {facts.map(([label, value], index) => <div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}
