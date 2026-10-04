import { load, save } from './common';

/**
 * Тимба Серф: магазин. Скины меняют вид бегуна, улучшения — бонусы. Монеты копятся в «заработано»,
 * а траты — в «потрачено»: оба числа только растут, поэтому при синхронизации между устройствами
 * побеждает больший (баланс — разница), а покупка не откатывается.
 */

export interface Skin {
  id: string;
  price: number;
  icon: string;
  jacket: number;
  pants: number;
  cap: number;
  skin: number;
  /** a cap on the head; some outfits have a helmet or a mask instead */
  showCap: boolean;
  /** what is added to the head */
  extra: 'none' | 'ears' | 'helmet' | 'antenna' | 'headband' | 'pirate' | 'crown';
  /** the jacket changes colour all the time */
  rainbow?: boolean;
  /** golden glow */
  glow?: number;
}

export const SKINS: readonly Skin[] = [
  { id: 'timba', price: 0, icon: '🧢', jacket: 0x18c29c, pants: 0x2b3a67, cap: 0xff5f9e, skin: 0xf2c9a0, showCap: true, extra: 'none' },
  { id: 'cat', price: 100, icon: '🐱', jacket: 0xff9a3c, pants: 0x5b4636, cap: 0xff9a3c, skin: 0xf2c9a0, showCap: false, extra: 'ears' },
  { id: 'ninja', price: 250, icon: '🥷', jacket: 0x22252e, pants: 0x22252e, cap: 0xe63946, skin: 0xe9c19a, showCap: false, extra: 'headband' },
  { id: 'astro', price: 500, icon: '🧑‍🚀', jacket: 0xf4f6fa, pants: 0xdfe3ea, cap: 0xffffff, skin: 0xf2c9a0, showCap: false, extra: 'helmet' },
  { id: 'robot', price: 900, icon: '🤖', jacket: 0x8d99ae, pants: 0x4a5568, cap: 0x8d99ae, skin: 0xb8c0cc, showCap: false, extra: 'antenna' },
  { id: 'pirate', price: 1500, icon: '🏴‍☠️', jacket: 0x9b2335, pants: 0x3a2d28, cap: 0x1b1b1f, skin: 0xe0b48a, showCap: false, extra: 'pirate' },
  { id: 'gold', price: 2500, icon: '👑', jacket: 0xffc83d, pants: 0xd9a200, cap: 0xffc83d, skin: 0xffe08a, showCap: false, extra: 'crown', glow: 0x4a3300 },
  { id: 'rainbow', price: 4000, icon: '🌈', jacket: 0xff5f9e, pants: 0x3a3f8f, cap: 0x32ade6, skin: 0xf2c9a0, showCap: true, extra: 'none', rainbow: true },
];
export const skinById = (id: string): Skin => SKINS.find((s) => s.id === id) ?? SKINS[0]!;

export interface Upgrade {
  id: 'magnet' | 'jet' | 'bank' | 'shield';
  icon: string;
  max: number;
  /** price of the next level, given the current one */
  price: (level: number) => number;
}

export const UPGRADES: readonly Upgrade[] = [
  { id: 'magnet', icon: '🧲', max: 5, price: (l) => 120 * 2 ** l },
  { id: 'jet', icon: '🚀', max: 5, price: (l) => 150 * 2 ** l },
  { id: 'bank', icon: '💰', max: 4, price: (l) => 300 * 2 ** l },
  { id: 'shield', icon: '🛡️', max: 3, price: (l) => [400, 1000, 2500][l]! },
];
/** a level of an upgrade in numbers */
export const MAGNET_TIME = 9; // seconds without upgrades
export const JET_TIME = 5.5;
export const MAGNET_BONUS = 1.5; // seconds per level
export const JET_BONUS = 1; // seconds per level
export const BANK_BONUS = 0.25; // of the coins of a run, per level

/** what an upgrade of this level gives: seconds, a share of the coins in percent, or the number of hits */
export function upgradeEffect(id: Upgrade['id'], level: number): number {
  if (id === 'magnet') return MAGNET_TIME + MAGNET_BONUS * level;
  if (id === 'jet') return JET_TIME + JET_BONUS * level;
  if (id === 'bank') return Math.round(BANK_BONUS * level * 100);
  return level;
}

export interface Shop {
  earned: number;
  spent: number;
  owned: string[];
  skin: string;
  up: Record<string, number>;
}

export const balance = (s: Shop) => Math.max(0, Math.floor(s.earned - s.spent));

export function loadShop(): Shop {
  // «subway:coins» was the only number before the shop: it counts as what was earned
  const earned = Math.max(load('subway:earned', 0), load('subway:coins', 0));
  const owned = SKINS.filter((s) => s.price === 0 || load(`subway:own:${s.id}`, 0) > 0).map((s) => s.id);
  const chosen = load<string>('subway:skin', 'timba');
  return {
    earned,
    spent: load('subway:spent', 0),
    owned,
    skin: owned.includes(chosen) ? chosen : 'timba',
    up: Object.fromEntries(UPGRADES.map((u) => [u.id, Math.min(u.max, load(`subway:up:${u.id}`, 0))])),
  };
}

export function saveEarned(s: Shop) {
  save('subway:earned', s.earned);
}

export function buySkin(s: Shop, id: string): Shop | null {
  const skin = SKINS.find((k) => k.id === id);
  if (!skin || s.owned.includes(id) || balance(s) < skin.price) return null;
  const next = { ...s, spent: s.spent + skin.price, owned: [...s.owned, id], skin: id };
  save('subway:spent', next.spent);
  save(`subway:own:${id}`, 1);
  save('subway:skin', id);
  return next;
}

export function selectSkin(s: Shop, id: string): Shop | null {
  if (!s.owned.includes(id) || s.skin === id) return null;
  save('subway:skin', id);
  return { ...s, skin: id };
}

export function buyUpgrade(s: Shop, id: string): Shop | null {
  const u = UPGRADES.find((k) => k.id === id);
  if (!u) return null;
  const level = s.up[id] ?? 0;
  if (level >= u.max || balance(s) < u.price(level)) return null;
  const next = { ...s, spent: s.spent + u.price(level), up: { ...s.up, [id]: level + 1 } };
  save('subway:spent', next.spent);
  save(`subway:up:${id}`, level + 1);
  return next;
}
