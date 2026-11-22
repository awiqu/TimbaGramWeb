import {
  giftAdminCommandSchema, giftAdminInventorySchema, giftAssetSchema, giftCommandSchema, giftMarketFiltersQuerySchema, giftMarketQuerySchema, giftOwnerSchema,
} from '@timba/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { assertAccess, rateLimit, requireAdminPerm, requireAuth, resolveToken, SESSION_COOKIE } from '../auth.js';
import { assertDevice } from '../devices.js';
import { db } from '../db.js';
import { notFound } from '../errors.js';
import { adminGiftCommand, saveGiftArt } from '../gifts/admin.js';
import { adminGiftInventory, adminGiftInventoryCommand } from '../gifts/adminInventory.js';
import { giftRollout } from '../gifts/data.js';
import { allGiftReleases, findGiftRecipient, giftCatalog, giftChatRecipients, giftCommand, giftDetails, giftEntry, giftMarket, giftMarketFilters, giftShowcase, publicGift } from '../gifts/service.js';
import { parse } from '../util.js';
import type { UserRow } from '../serialize.js';

const paramsOwner = giftOwnerSchema.extend({ id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) });
const showcaseQuery = z.object({
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  collection: z.string().uuid().optional(),
  preview: z.literal('1').optional(),
  collectible: z.literal('1').optional(),
});
const idParam = z.object({ id: z.string().uuid() });
const artParam = z.object({ id: z.string().regex(/^[a-f0-9]{64}$/) });

export default async function giftRoutes(app: FastifyInstance) {
  const auth = { preHandler: requireAuth };
  const admin = { preHandler: requireAdminPerm('gifts') };
  app.get('/api/gifts', auth, async req => giftCatalog(req.auth.user));
  app.get('/api/gifts/entry/:type/:id', auth, async req => giftEntry(parse(paramsOwner, req.params), req.auth.user));
  app.get('/api/gifts/showcase/:type/:id', auth, async req => {
    const { offset, collection, preview, collectible } = parse(showcaseQuery, req.query);
    return giftShowcase(parse(paramsOwner, req.params), req.auth.user, offset, collection, preview === '1', collectible === '1');
  });
  app.get('/api/gifts/chat/:id/recipients', auth, async req => {
    const { id } = parse(z.object({ id: z.coerce.number().int().positive() }), req.params);
    return giftChatRecipients(id, req.auth.user);
  });
  app.get('/api/gifts/recipient', auth, async req => {
    const { username } = parse(z.object({ username: z.string().trim().min(1).max(48) }), req.query);
    return findGiftRecipient(username, req.auth.user);
  });
  app.get('/api/gifts/inventory/:id', auth, async req => giftDetails(parse(idParam, req.params).id, req.auth.user));
  app.get('/api/gifts/public/:id', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const session = resolveToken(req.cookies[SESSION_COOKIE]);
    let viewer: UserRow | undefined;
    if (session) {
      try {
        assertAccess(session.user, session.session);
        assertDevice(req.deviceId, session.user, session.session);
        viewer = session.user;
      } catch {
        // The artwork can still be opened through the permanent public link.
      }
    }
    return publicGift(parse(idParam, req.params).id, viewer);
  });
  app.get('/api/gifts/art/:id', async (req, reply) => {
    const { id } = parse(artParam, req.params);
    const asset = db.prepare('SELECT content FROM gift_assets WHERE id = ?').get(id) as { content: Buffer } | undefined;
    if (!asset) throw notFound();
    return reply.header('Cache-Control', 'private, max-age=31536000, immutable').type('image/webp').send(asset.content);
  });
  app.get('/api/gifts/market/filters', auth, async req =>
    giftMarketFilters(parse(giftMarketFiltersQuerySchema, req.query).release));
  app.get('/api/gifts/market', auth, async req => giftMarket(parse(giftMarketQuerySchema, req.query), req.auth.user));
  app.post('/api/gifts/operations', auth, async req => {
    rateLimit(`gifts:${req.auth.user.id}`, 60, 60_000);
    return giftCommand(req.auth.user, parse(giftCommandSchema, req.body));
  });
  app.get('/api/gifts/admin', admin, async req => ({ releases: allGiftReleases(req.auth.user), rollout: giftRollout() }));
  app.post('/api/gifts/admin', admin, async req => adminGiftCommand(req.auth.user, parse(giftAdminCommandSchema, req.body)));
  const inventoryParams = z.object({ id: paramsOwner.shape.id });
  app.get('/api/admin/users/:id/gifts', admin, async req => adminGiftInventory(req.auth.user,
    parse(inventoryParams, req.params).id, parse(showcaseQuery.pick({ offset: true }), req.query).offset));
  app.post('/api/admin/users/:id/gifts', admin, async req => {
    rateLimit(`gift-inventory:${req.auth.user.id}`, 60, 60_000);
    return adminGiftInventoryCommand(req.auth.user, parse(inventoryParams, req.params).id, parse(giftAdminInventorySchema, req.body));
  });
  app.post('/api/gifts/admin/art', { ...admin, bodyLimit: 4_205_000 }, async req => {
    rateLimit(`gift-art:${req.auth.user.id}`, 30, 60_000);
    return saveGiftArt(req.auth.user, parse(giftAssetSchema, req.body));
  });
}
