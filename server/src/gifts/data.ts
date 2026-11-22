import { GIFT_TRAIT_KINDS, type GiftCardDTO, type GiftMessageDTO, type GiftParty, type GiftPreferences, type GiftReleaseTerms, type GiftRollout, type GiftListingDTO } from '@timba/shared';
import { decryptText } from '../crypt.js';
import { db } from '../db.js';

export const defaultGiftPreferences: GiftPreferences = {
  autoShow: false, ordinary: true, limited: true, collectible: true, channel: false,
};

export interface ReleaseRow {
  id: string;
  active_version: number;
  status: 'draft' | 'published' | 'paused';
  published_at: number | null;
  sold: number;
  numbered: number;
  terms: string;
}
export const releaseQuery = `
  SELECT r.*, v.terms FROM gift_releases r
  JOIN gift_release_versions v ON v.release_id = r.id AND v.version = r.active_version
`;

export interface GiftRow {
  id: string;
  release_id: string;
  version: number;
  profile_id: number | null;
  buyer_id: number | null;
  sender_id: number | null;
  bought_at: number;
  prepaid: number;
  anonymous: number;
  greeting: string;
  number: number | null;
  traits: string | null;
  destroyed_at: number | null;
  removed_by_admin: number;
  visible: number;
  pinned: number;
  terms: string;
}
export const giftQuery = `
  SELECT i.*, v.terms FROM gift_instances i
  JOIN gift_release_versions v ON v.release_id = i.release_id AND v.version = i.version
`;
export interface ListingRow {
  id: string;
  gift_id: string;
  seller_id: number;
  revision: number;
  price: number;
  updated_at: number;
}
export function giftCard(row: GiftRow, terms = JSON.parse(row.terms) as GiftReleaseTerms): GiftCardDTO {
  const { title, image, price, upgradePrice } = terms;
  const traits: GiftCardDTO['traits'] = row.traits ? JSON.parse(row.traits) : null;
  const card: GiftCardDTO = { id: row.id, release: row.release_id, title, image, number: row.number, traits };
  if (traits) {
    const chance = GIFT_TRAIT_KINDS.reduce((p, kind) => p * traits[kind].weight / 100, 1);
    card.estimatedValue = Math.round((price + (upgradePrice ?? 0)) * (1 + Math.log10(1 / chance)));
  }
  return card;
}
export function listingDTO(row: ListingRow, card: GiftCardDTO): GiftListingDTO {
  return { id: row.id, card, price: row.price, revision: row.revision, updatedAt: row.updated_at };
}
export function giftRollout(): GiftRollout {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'gifts'").get() as { value: string };
  return JSON.parse(row.value) as GiftRollout;
}

interface Delivery extends GiftRow {
  message_id: number;
  delivery_greeting: string;
  debited: number | null;
  viewers: string;
  recipient: string;
  kind: GiftMessageDTO['kind'];
}

/** Delivery cards belong only to the original conversation. Never add private fields to its unscoped preview. */
export function giftMessageCards(messageIds: number[], viewerId?: number): Map<number, GiftMessageDTO> {
  if (!messageIds.length || viewerId === undefined) return new Map();
  const rows = db.prepare(`SELECT i.*, v.terms, d.message_id, d.greeting AS delivery_greeting, d.viewers, d.recipient, d.kind, d.debited
    FROM gift_deliveries d JOIN gift_instances i ON i.id = d.gift_id
    JOIN gift_release_versions v ON v.release_id = i.release_id AND v.version = i.version
    WHERE d.message_id IN (${messageIds.map(() => '?').join(',')})`).all(...messageIds) as Delivery[];
  const cards = new Map<number, GiftMessageDTO>();
  for (const row of rows) {
    const viewers = JSON.parse(row.viewers) as number[];
    if (!viewers.includes(viewerId)) continue;
    const terms = JSON.parse(row.terms) as GiftReleaseTerms;
    cards.set(row.message_id, {
      ...(viewerId === viewers[0] && row.debited !== null && row.number === null ? { debited: row.debited } : {}),
      ...(viewerId === viewers[0] && row.kind !== 'transfer' ? { purchasedByViewer: true } : {}),
      ...(row.kind === 'buy' && row.number === null ? { purchasePrice: terms.price } : {}),
      card: giftCard(row, terms), greeting: decryptText(row.delivery_greeting), destroyed: row.destroyed_at !== null,
      ...(row.removed_by_admin ? { removedByAdmin: true } : {}),
      kind: row.kind, recipient: JSON.parse(row.recipient) as GiftParty,
    });
  }
  return cards;
}
