import {
  GIFT_PAGE_SIZE, GIFT_TRAIT_KINDS,
  type GiftAdminInventoryCommand, type GiftAdminInventoryDTO, type GiftOwner, type GiftReleaseTerms, type GiftTrait,
} from '@timba/shared';
import { canModerateUser } from '../adminRoles.js';
import { encryptText } from '../crypt.js';
import { db } from '../db.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { displayName, getUserRow, type UserRow } from '../serialize.js';
import { txt } from '../strings.js';
import { giftQuery, type GiftRow } from './data.js';
import {
  catalogGiftFactory, giftUpgrader, invalidate, listingFor, mutateGift, ownedGift,
  ownerInfo, prefs, profileFor, releaseRow, saveShowcaseSettings, updateDeliveryCards,
} from './service.js';

function inventoryUser(admin: UserRow, userId: number) {
  const user = getUserRow(userId);
  if (!user || user.is_bot) throw notFound(txt.errors.userNotFound);
  if (user.id !== admin.id && !canModerateUser(admin, user)) throw forbidden();
  return user;
}

export function adminGiftInventory(admin: UserRow, userId: number, offset: number): GiftAdminInventoryDTO {
  const user = inventoryUser(admin, userId);
  const owner = { type: 'user' as const, id: userId, name: displayName(user), username: user.username };
  const profile = profileFor(owner);
  return {
    count: (db.prepare('SELECT count(*) AS count FROM gift_instances WHERE profile_id = ? AND destroyed_at IS NULL')
      .get(profile?.id ?? null) as { count: number }).count,
    items: (db.prepare(giftQuery + ` WHERE i.profile_id = ? AND i.destroyed_at IS NULL
      ORDER BY i.pinned DESC, i.bought_at DESC, i.id LIMIT ? OFFSET ?`)
      .all(profile?.id ?? null, GIFT_PAGE_SIZE, offset) as GiftRow[]).map(gift => ({
      ...ownedGift(gift, owner, userId), version: gift.version, boughtAt: gift.bought_at,
      prepaid: !!gift.prepaid, terms: JSON.parse(gift.terms) as GiftReleaseTerms,
    })),
    preferences: prefs(profile),
    collections: db.prepare('SELECT id, name FROM gift_collections WHERE profile_id = ? ORDER BY name, id')
      .all(profile?.id ?? null) as GiftAdminInventoryDTO['collections'],
  };
}

function transferTarget(admin: UserRow, username: string, sourceId: number) {
  const name = username.replace(/^@/, '');
  const user = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(name) as { id: number } | undefined;
  const channel = db.prepare("SELECT id FROM chats WHERE type = 'channel' AND public_username = ? COLLATE NOCASE")
    .get(name) as { id: number } | undefined;
  const owner: GiftOwner | undefined = user ? { type: 'user', id: user.id } : channel && { type: 'channel', id: channel.id };
  const info = owner && ownerInfo(owner);
  if (!info?.manager || info.manager.is_banned) throw notFound(txt.gifts.recipient);
  inventoryUser(admin, info.manager.id);
  if (info.owner.type === 'user' && info.owner.id === sourceId) throw badRequest(txt.gifts.sameOwner);
  return { owner: info.owner, managerId: info.manager.id };
}

function editGift(profile: number, command: Extract<GiftAdminInventoryCommand, { action: 'inventoryEdit' }>, t: number) {
  const gift = db.prepare(giftQuery + ' WHERE i.profile_id = ? AND i.id = ? AND i.destroyed_at IS NULL')
    .get(profile, command.gift) as GiftRow | undefined;
  if (!gift) throw notFound(txt.gifts.giftNotFound);
  const terms = JSON.parse(gift.terms) as GiftReleaseTerms;
  const canPrepay = gift.number === null && terms.upgradePrice !== null;
  if (command.prepaid && !canPrepay && !gift.prepaid) throw badRequest(txt.gifts.upgradeUnavailable);
  if ((gift.number !== null) !== (command.traits !== null)) throw conflict(txt.gifts.changed);
  let traits: Record<string, GiftTrait> | null = null;
  if (command.traits) {
    traits = {};
    for (const kind of GIFT_TRAIT_KINDS) {
      const trait = terms.traits?.[kind].find(item => item.key === command.traits?.[kind]);
      if (!trait) throw badRequest(txt.gifts.changed);
      traits[kind] = trait;
    }
  }

  const listing = listingFor(gift.id);
  if ((listing?.revision ?? null) !== (command.listing?.revision ?? null)) throw conflict(txt.gifts.changed, 'gift_lot_changed');
  const traitsJson = traits && JSON.stringify(traits);
  if (listing && command.listing && (listing.price !== command.listing.price || traitsJson !== gift.traits)) {
    const { listing_revision } = db.prepare('UPDATE gift_instances SET listing_revision = listing_revision + 1 WHERE id = ? RETURNING listing_revision')
      .get(gift.id) as { listing_revision: number };
    db.prepare('UPDATE gift_listings SET price = ?, revision = ?, updated_at = ? WHERE id = ?')
      .run(command.listing.price, listing_revision, t, listing.id);
  }

  const selection = JSON.stringify(command.collectionIds);
  const { count } = db.prepare('SELECT count(*) AS count FROM gift_collections WHERE profile_id = ? AND id IN (SELECT value FROM json_each(?))')
    .get(profile, selection) as { count: number };
  if (count !== command.collectionIds.length) throw notFound(txt.gifts.collectionNotFound);
  db.prepare('DELETE FROM gift_collection_items WHERE gift_id = ? AND collection_id NOT IN (SELECT value FROM json_each(?))')
    .run(gift.id, selection);
  db.prepare('INSERT OR IGNORE INTO gift_collection_items(collection_id, gift_id) SELECT value, ? FROM json_each(?)')
    .run(gift.id, selection);
  db.prepare(`UPDATE gift_instances SET visible = ?, pinned = ?, anonymous = ?, prepaid = ?, greeting = ?, traits = ? WHERE id = ?`)
    .run(Number(command.visible), Number(command.visible && command.pinned), Number(command.anonymous),
      canPrepay ? (command.prepaid ? terms.upgradePrice : 0) : gift.prepaid, encryptText(command.greeting), traitsJson, gift.id);
}

export function adminGiftInventoryCommand(admin: UserRow, userId: number, command: GiftAdminInventoryCommand) {
  inventoryUser(admin, userId);
  const owner = { type: 'user' as const, id: userId };
  return mutateGift(admin, command.requestId, command.action, { userId, command }, (t, after) => {
    const profile = profileFor(owner, true);
    const users = [userId];
    invalidate(after, users, true);

    switch (command.action) {
      case 'inventoryPreferences':
        saveShowcaseSettings(profile, { action: 'preferences', preferences: command.preferences });
        return {};
      case 'inventoryCollection':
        saveShowcaseSettings(profile, command.name === null
          ? { action: 'removeCollection', collection: command.collection }
          : { action: 'collection', collection: command.collection, name: command.name });
        return {};
      case 'inventoryEdit':
        editGift(profile.id, command, t);
        updateDeliveryCards(command.gift, after);
        return { gift: command.gift, affected: 1 };
      case 'inventoryGrant': {
        const release = releaseRow(command.release);
        if (!release || release.active_version !== command.version) throw conflict(txt.gifts.changed);
        const terms = JSON.parse(release.terms) as GiftReleaseTerms;
        if (terms.supply !== null && release.sold + command.quantity > terms.supply) throw conflict(txt.gifts.soldOut);
        if (command.upgrade && !terms.traits) throw conflict(txt.gifts.upgradeUnavailable);
        db.prepare('UPDATE gift_releases SET sold = sold + ? WHERE id = ?').run(command.quantity, release.id);
        const create = catalogGiftFactory(admin, { ...terms, release: release.id, version: release.active_version }, t,
          { greeting: '', anonymous: false, prepaid: 0, upgrade: command.upgrade, grant: true });
        for (let i = 0; i < command.quantity; i++) create(profile);
        return { affected: command.quantity };
      }
      case 'inventoryBatch': {
        const { selection, operation } = command;
        const ids = 'ids' in selection ? JSON.stringify(selection.ids) : null;
        const where = 'profile_id = @profile AND destroyed_at IS NULL AND (@ids IS NULL OR id IN (SELECT value FROM json_each(@ids)))';
        const args = { profile: profile.id, ids };
        const { count } = db.prepare(`SELECT count(*) AS count FROM gift_instances WHERE ${where}`).get(args) as { count: number };
        if (count !== ('count' in selection ? selection.count : selection.ids.length)) {
          throw conflict(txt.gifts.inventoryChanged, 'gift_inventory_changed');
        }

        let affected = count;
        switch (operation.kind) {
          case 'transfer': {
            const target = transferTarget(admin, operation.username, userId);
            const destination = profileFor(target.owner, true);
            const move = db.prepare(`UPDATE gift_instances SET profile_id = @destination WHERE ${where} RETURNING id`);
            const moveArgs = { ...args, destination: destination.id };
            if (prefs(destination).autoShow) {
              const gifts = move.all(moveArgs) as { id: string }[];
              const show = db.prepare('UPDATE gift_instances SET visible = 1 WHERE id = ?');
              for (const gift of gifts) show.run(gift.id);
            } else move.run(moveArgs);
            users.push(target.managerId);
            break;
          }
          case 'delete': {
            const gifts = db.prepare(`UPDATE gift_instances SET destroyed_at = @time, removed_by_admin = 1,
              profile_id = NULL, greeting = '', sender_id = NULL WHERE ${where} RETURNING id`)
              .all({ ...args, time: t }) as { id: string }[];
            for (const gift of gifts) updateDeliveryCards(gift.id, after);
            break;
          }
          case 'upgrade': {
            const candidates = db.prepare(giftQuery + ` WHERE i.${where} AND number IS NULL`).all(args) as GiftRow[];
            const upgraders = new Map<string, ReturnType<typeof giftUpgrader>>();
            affected = 0;
            for (const gift of candidates) {
              const { traits } = JSON.parse(gift.terms) as GiftReleaseTerms;
              if (!traits) continue;
              const key = `${gift.release_id}:${gift.version}`;
              let upgrade = upgraders.get(key);
              if (!upgrade) {
                upgrade = giftUpgrader(gift.release_id, traits);
                upgraders.set(key, upgrade);
              }
              upgrade(gift.id);
              updateDeliveryCards(gift.id, after);
              affected++;
            }
            break;
          }
          case 'unlist':
            affected = db.prepare(`DELETE FROM gift_listings WHERE gift_id IN (SELECT id FROM gift_instances WHERE ${where})`).run(args).changes;
            break;
          default: {
            const assignments = { show: 'visible = 1', hide: 'visible = 0, pinned = 0', pin: 'visible = 1, pinned = 1', unpin: 'pinned = 0' };
            db.prepare(`UPDATE gift_instances SET ${assignments[operation.kind]} WHERE ${where}`).run(args);
          }
        }
        return { affected, skipped: count - affected };
      }
    }
  });
}
