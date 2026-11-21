import { GIFT_TRAIT_KINDS, type GiftCardDTO, type GiftReleaseTerms } from '@timba/shared';
import { API_BASE } from '../../lib/api';
import { t } from '../../strings';

export const giftArtUrl = (path: string) => path.startsWith('/api/') ? API_BASE + path : path;

export function GiftArt({ gift, large = false }: {
  gift: Pick<GiftCardDTO, 'title' | 'image' | 'traits' | 'number'> | Pick<GiftReleaseTerms, 'title' | 'image'>;
  large?: boolean;
}) {
  const traits = 'number' in gift ? gift.traits : null;
  return (
    <div className={`gift-art${large ? ' gift-art-large' : ''}`}>
      {traits && <img src={giftArtUrl(traits.background.image)} className="gift-background" alt="" />}
      {traits && <img src={giftArtUrl(traits.pattern.image)} className="gift-pattern" alt="" />}
      <img src={giftArtUrl(traits?.model.image ?? gift.image)} className="gift-model" alt={gift.title} />
    </div>
  );
}

export function GiftTraits({ gift }: { gift: GiftCardDTO }) {
  const traits = gift.traits;
  if (!traits) return null;
  return (
    <dl className="gift-spec">
      {GIFT_TRAIT_KINDS.map(kind => (
        <div key={kind}>
          <dt>{t.gifts[kind]}</dt>
          <dd>{traits[kind].name} <span>{traits[kind].weight}%</span></dd>
        </div>
      ))}
    </dl>
  );
}
