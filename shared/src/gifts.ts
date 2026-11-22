import { z } from 'zod';

export const GIFT_EXCHANGE_MS = 7 * 24 * 60 * 60 * 1000;
export const GIFT_PAGE_SIZE = 24;
export const GIFT_MAX_PRICE = 1_000_000_000;
export const GIFT_MAX_ORDER = 1_000_000;
export const GIFT_MAX_CHAT_RECIPIENTS = 100;
const giftTotal = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const GIFT_TRAIT_KINDS = ['model', 'background', 'pattern'] as const;
export const GIFT_DEFAULT_TRAIT_WEIGHTS = [60, 25, 10, 5] as const;

const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const key = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(48);
const uuid = z.string().uuid();
const price = z.number().int().min(1).max(GIFT_MAX_PRICE);
const asset = z.string().regex(/^\/(?:gifts\/[a-z0-9-]+\.webp|api\/gifts\/art\/[a-f0-9]{64})$/);

export const giftOwnerSchema = z.object({ type: z.enum(['user', 'channel']), id });
export const giftTraitSchema = z.object({
  key,
  name: z.string().trim().min(1).max(60),
  weight: z.number().int().min(1).max(100),
  image: asset,
});
const traitSet = z.array(giftTraitSchema).min(3).max(4).refine(
  (items) => new Set(items.map(t => t.key)).size === items.length && items.reduce((sum, t) => sum + t.weight, 0) === 100,
  'Укажите разные идентификаторы и веса с суммой 100%',
);
export const giftReleaseSchema = z.object({
  title: z.string().trim().min(1).max(80),
  image: asset,
  price,
  supply: id.max(GIFT_MAX_ORDER).nullable(),
  upgradePrice: z.number().int().min(1).max(GIFT_MAX_PRICE + 1).nullable(),
  buyerLimit: id.max(1_000_000).nullable(),
  traits: z.object({ model: traitSet, background: traitSet, pattern: traitSet }).nullable(),
}).refine((item) => item.supply === null ? !item.traits && item.upgradePrice === null : !!item.traits && item.upgradePrice !== null,
  'Для лимитированного выпуска укажите тираж, стоимость улучшения и все признаки')
  .refine(item => item.upgradePrice === null || item.upgradePrice > item.price, 'Улучшение должно стоить дороже подарка');

export const giftPreferencesSchema = z.object({
  autoShow: z.boolean(),
  ordinary: z.boolean(),
  limited: z.boolean(),
  collectible: z.boolean(),
  channel: z.boolean(),
});

const request = z.object({ requestId: uuid });
export const giftCommandSchema = z.discriminatedUnion('action', [
  request.extend({ action: z.literal('buy'), release: key, version: id, total: giftTotal, recipient: giftOwnerSchema,
    prepay: z.boolean(), greeting: z.string().trim().max(500), anonymous: z.boolean() }),
  request.extend({
    action: z.literal('buyChat'), chatId: id, release: key, version: id, total: giftTotal,
    recipients: z.array(giftOwnerSchema).min(1).max(GIFT_MAX_CHAT_RECIPIENTS)
      .refine(items => new Set(items.map(item => `${item.type}:${item.id}`)).size === items.length),
    upgrade: z.boolean(), greeting: z.string().trim().max(500), anonymous: z.boolean(),
  }),
  request.extend({ action: z.literal('upgrade'), gift: uuid, price: z.number().int().min(0).max(GIFT_MAX_PRICE + 1) }),
  request.extend({ action: z.literal('exchange'), gift: uuid }),
  request.extend({ action: z.literal('transfer'), gift: uuid, recipient: giftOwnerSchema }),
  request.extend({ action: z.literal('display'), gift: uuid, visible: z.boolean(), pinned: z.boolean() }),
  request.extend({ action: z.literal('preferences'), owner: giftOwnerSchema, preferences: giftPreferencesSchema }),
  request.extend({ action: z.literal('collection'), owner: giftOwnerSchema, collection: uuid, name: z.string().trim().min(1).max(60) }),
  request.extend({ action: z.literal('removeCollection'), owner: giftOwnerSchema, collection: uuid }),
  request.extend({ action: z.literal('collect'), gift: uuid, collection: uuid, included: z.boolean() }),
  request.extend({ action: z.literal('list'), gift: uuid, price, expectedRevision: id.nullable() }),
  request.extend({ action: z.literal('unlist'), gift: uuid, expectedRevision: id }),
  request.extend({ action: z.literal('buyLot'), lot: uuid, revision: id, price, recipient: giftOwnerSchema,
    chatId: id.optional(), greeting: z.string().trim().max(500).optional(), anonymous: z.boolean().optional() }),
]);
export const giftAdminCommandSchema = z.discriminatedUnion('action', [
  request.extend({ action: z.literal('release'), release: key, expectedVersion: id.nullable(), terms: giftReleaseSchema }),
  request.extend({ action: z.literal('publication'), release: key, expectedVersion: id, status: z.enum(['draft', 'published', 'paused']),
    publishedAt: id.max(8_640_000_000_000_000).nullable() }),
  request.extend({ action: z.literal('moderate'), lot: uuid }),
  request.extend({ action: z.literal('rollout'), mode: z.enum(['off', 'test', 'all']), testers: z.array(id).max(500) }),
]);
const distinctIds = (items: string[]) => new Set(items).size === items.length;
const inventorySelection = z.union([
  z.object({ all: z.literal(true), count: id }),
  z.object({ ids: z.array(uuid).min(1).max(500).refine(distinctIds) }),
]);
const inventoryOperation = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('transfer'), username: z.string().trim().min(1).max(48) }),
  z.object({ kind: z.enum(['delete', 'upgrade', 'show', 'hide', 'pin', 'unpin', 'unlist']) }),
]);
export const giftAdminInventorySchema = z.discriminatedUnion('action', [
  request.extend({ action: z.literal('inventoryBatch'), selection: inventorySelection, operation: inventoryOperation }),
  request.extend({ action: z.literal('inventoryEdit'), gift: uuid, visible: z.boolean(), pinned: z.boolean(),
    anonymous: z.boolean(), prepaid: z.boolean(), greeting: z.string().trim().max(500), collectionIds: z.array(uuid).refine(distinctIds),
    traits: z.object({ model: key, background: key, pattern: key }).nullable(),
    listing: z.object({ revision: id, price }).nullable(),
  }),
  request.extend({ action: z.literal('inventoryGrant'), release: key, version: id, quantity: id.max(100), upgrade: z.boolean() }),
  request.extend({ action: z.literal('inventoryPreferences'), preferences: giftPreferencesSchema }),
  request.extend({ action: z.literal('inventoryCollection'), collection: uuid, name: z.string().trim().min(1).max(60).nullable() }),
]);
export const giftMarketFiltersQuerySchema = z.object({ release: key.optional() });
export const giftMarketQuerySchema = giftMarketFiltersQuerySchema.extend({ model: z.string().trim().min(1).max(60).optional(), background: z.string().trim().min(1).max(60).optional(), pattern: z.string().trim().min(1).max(60).optional(),
  sort: z.enum(['price', 'priceDesc', 'number', 'recent']).default('recent'),
  priceMin: z.coerce.number().int().min(1).max(GIFT_MAX_PRICE).optional(),
  priceMax: z.coerce.number().int().min(1).max(GIFT_MAX_PRICE).optional(),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
}).refine(query => query.priceMin === undefined || query.priceMax === undefined || query.priceMin <= query.priceMax);
export const giftAssetSchema = request.extend({ data: z.string().min(4).max(4_200_000).regex(/^[A-Za-z0-9+/]+={0,2}$/) });

export type GiftOwner = z.infer<typeof giftOwnerSchema>;
export type GiftTrait = z.infer<typeof giftTraitSchema>;
export type GiftTraitKind = (typeof GIFT_TRAIT_KINDS)[number];
export type GiftReleaseTerms = z.infer<typeof giftReleaseSchema>;
export type GiftPreferences = z.infer<typeof giftPreferencesSchema>;
export type GiftCommand = z.infer<typeof giftCommandSchema>;
export type GiftAdminCommand = z.infer<typeof giftAdminCommandSchema>;
export type GiftAdminInventoryCommand = z.infer<typeof giftAdminInventorySchema>;
export type GiftAdminInventorySelection = z.infer<typeof inventorySelection>;
export type GiftAdminInventoryOperation = z.infer<typeof inventoryOperation>;
export type GiftMarketQuery = z.infer<typeof giftMarketQuerySchema>;
export type GiftAssetRequest = z.infer<typeof giftAssetSchema>;
export type GiftRollout = { mode: 'off' | 'test' | 'all'; testers: number[] };

export interface GiftCatalogItem extends GiftReleaseTerms {
  release: string;
  version: number;
  remaining: number | null;
  buyerRemaining: number | null;
}

export interface GiftAdminRelease extends GiftCatalogItem {
  presetTraits?: NonNullable<GiftReleaseTerms['traits']>;
  status: 'draft' | 'published' | 'paused';
  publishedAt: number | null;
  sold: number;
}

export const GIFT_KINDS = ['ordinary', 'limited', 'collectible'] as const;
export type GiftKind = (typeof GIFT_KINDS)[number];

export interface GiftParty extends GiftOwner {
  name: string;
  username: string | null;
}

export interface GiftRecipient extends GiftParty {
  accepts: GiftKind[];
}

export interface GiftCardDTO {
  id: string;
  release: string;
  title: string;
  image: string;
  number: number | null;
  estimatedValue?: number;
  traits: Record<GiftTraitKind, GiftTrait> | null;
}

export interface GiftMessageDTO {
  card: GiftCardDTO;
  kind: 'buy' | 'transfer' | 'buyLot';
  recipient: GiftParty;
  sender?: GiftParty;
  debited?: number;
  purchasePrice?: number;
  purchasedByViewer?: boolean;
  greeting: string;
  destroyed: boolean;
  removedByAdmin?: boolean;
}

export interface PublicGiftDTO extends GiftCardDTO {
  owner?: GiftParty;
  sender?: GiftParty;
  pinned?: boolean;
  onSale?: boolean;
}

export interface GiftMarketFiltersDTO {
  releases: { id: string; title: string }[];
  traits: Record<GiftTraitKind, string[]>;
}

export interface GiftListingDTO {
  id: string;
  card: GiftCardDTO;
  price: number;
  revision: number;
  updatedAt: number;
  mine?: boolean;
}

export interface OwnedGiftDTO extends PublicGiftDTO {
  visible: boolean;
  pinned: boolean;
  collectionIds: string[];
  greeting: string;
  anonymous: boolean;
  upgradePrice: number | null;
  exchangeValue: number | null;
  exchangeUntil: number;
  listing: GiftListingDTO | null;
}

export interface GiftEntryDTO {
  owner: GiftParty;
  mine: boolean;
  canSend: boolean;
  accepts: GiftKind[];
  hasVisible: boolean;
  count: number;
}

export interface GiftAdminInventoryItem extends OwnedGiftDTO {
  version: number;
  boughtAt: number;
  prepaid: boolean;
  terms: GiftReleaseTerms;
}

export interface GiftAdminInventoryDTO {
  count: number;
  items: GiftAdminInventoryItem[];
  preferences: GiftPreferences;
  collections: GiftShowcaseDTO['collections'];
}

export interface GiftShowcaseDTO {
  owner: GiftParty;
  mine: boolean;
  canSend: boolean;
  preferences?: GiftPreferences;
  collections: { id: string; name: string }[];
  items: (PublicGiftDTO | OwnedGiftDTO)[];
  hasMore: boolean;
}

export interface GiftReceipt {
  requestId: string;
  action: GiftCommand['action'] | GiftAdminCommand['action'] | GiftAdminInventoryCommand['action'] | 'art' | 'botOrder';
  createdAt: number;
  gift?: string;
  lot?: string;
  version?: number;
  messages?: number[];
  chatId?: number;
  debited?: number;
  credited?: number;
  fee?: number;
  image?: string;
  affected?: number;
  skipped?: number;
}
