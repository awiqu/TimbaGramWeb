import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { EV, GIFT_TRAIT_KINDS, type GiftAdminCommand, type GiftAssetRequest } from '@timba/shared';
import { db } from '../db.js';
import { badRequest, conflict } from '../errors.js';
import { toAll } from '../realtime.js';
import type { UserRow } from '../serialize.js';
import { txt } from '../strings.js';
import { STOCK_GIFTS } from './migration.js';
import { mutateGift, releaseRow, replayGiftReceipt } from './service.js';
import { timbaDrafts } from './timbaDrafts.js';

const stockImages = new Set<string>();
for (const gift of STOCK_GIFTS) {
  stockImages.add(`/gifts/${gift.key}.webp`);
  if (gift.supply !== null) {
    for (const kind of GIFT_TRAIT_KINDS) {
      for (const index of [1, 2, 3]) stockImages.add(`/gifts/${gift.key}-${kind}-${index}.webp`);
    }
  }
}
for (const { terms } of timbaDrafts) {
  stockImages.add(terms.image);
  for (const kind of GIFT_TRAIT_KINDS) {
    for (const trait of terms.traits[kind]) stockImages.add(trait.image);
  }
}

function assertArt(path: string) {
  if (stockImages.has(path)) return;
  const id = path.split('/').at(-1);
  if (!db.prepare('SELECT 1 FROM gift_assets WHERE id = ?').get(id)) throw badRequest(txt.gifts.invalidArt);
}

export function adminGiftCommand(admin: UserRow, command: GiftAdminCommand) {
  return mutateGift(admin, command.requestId, command.action, command, (t, after) => {
    after.push(() => toAll(EV.giftsUpdate, {}));
    switch (command.action) {
      case 'rollout':
        db.prepare("UPDATE app_settings SET value = ? WHERE key = 'gifts'")
          .run(JSON.stringify({ mode: command.mode, testers: [...new Set(command.testers)] }));
        return {};
      case 'moderate':
        db.prepare('DELETE FROM gift_listings WHERE id = ?').run(command.lot);
        return { lot: command.lot };
      case 'publication': {
        const row = releaseRow(command.release);
        if (!row || row.active_version !== command.expectedVersion) throw conflict(txt.gifts.changed);
        const scheduledAt = command.status === 'published' ? command.publishedAt ?? t : null;
        db.prepare('UPDATE gift_releases SET status = ?, published_at = ? WHERE id = ?')
          .run(command.status, scheduledAt, command.release);
        return { version: row.active_version };
      }
      case 'release': {
        const row = releaseRow(command.release);
        const { terms } = command;
        if ((row?.active_version ?? null) !== command.expectedVersion) throw conflict(txt.gifts.changed);
        if (row && row.sold > 0) {
          const previous = JSON.parse(row.terms) as typeof terms;
          if ((previous.supply === null) !== (terms.supply === null) ||
            (terms.supply !== null && terms.supply < row.sold)) throw conflict(txt.gifts.invalidSupply);
        }
        assertArt(terms.image);
        if (terms.traits) {
          for (const kind of GIFT_TRAIT_KINDS) for (const trait of terms.traits[kind]) assertArt(trait.image);
        }
        const version = (row?.active_version ?? 0) + 1;
        if (!row) db.prepare('INSERT INTO gift_releases(id, active_version) VALUES (?, ?)').run(command.release, version);
        db.prepare('INSERT INTO gift_release_versions(release_id, version, terms) VALUES (?, ?, ?)')
          .run(command.release, version, JSON.stringify(terms));
        if (row) db.prepare('UPDATE gift_releases SET active_version = ? WHERE id = ?').run(version, command.release);
        return { version };
      }
    }
  });
}

export async function saveGiftArt(admin: UserRow, request: GiftAssetRequest) {
  const original = Buffer.from(request.data, 'base64');
  const source = createHash('sha256').update(original).digest('hex');
  const previous = replayGiftReceipt(admin, request.requestId, 'art', source);
  if (previous) return previous;
  let webp: Buffer;
  try {
    const input = sharp(original, { limitInputPixels: 12_000_000 });
    const metadata = await input.metadata();
    if (!['png', 'webp', 'jpeg', 'avif'].includes(metadata.format ?? '') || (metadata.pages ?? 1) > 1) {
      throw new Error('Unsupported image');
    }
    webp = await input.rotate().resize(768, 768, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 }).toBuffer();
  } catch {
    throw badRequest(txt.gifts.invalidArt);
  }
  const id = createHash('sha256').update(webp).digest('hex');
  return mutateGift(admin, request.requestId, 'art', source, () => {
    db.prepare('INSERT OR IGNORE INTO gift_assets(id, content) VALUES (?, ?)').run(id, webp);
    return { image: `/api/gifts/art/${id}` };
  });
}
