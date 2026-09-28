import {
  adminBankGiveSchema,
  adminBankPromoPatchSchema,
  adminBankPromoSchema,
  adminBankSettingsSchema,
  bankAiSchema,
  bankPromoSchema,
  bankTopupSchema,
  bankTransferSchema,
  casinoRouletteSchema,
  casinoSlotsSchema,
  redeemPromoSchema,
  type RouletteBet,
  BANK_TOPUP_PHONE,
  EV,
} from '@timba/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAdmin, requireAuth } from '../auth.js';
import {
  activatePromo,
  adminCreatePromo,
  adminDeletePromo,
  adminAccount,
  adminGive,
  adminOps,
  adminOverview,
  adminSetBanned,
  adminUpdatePromo,
  askSmartTim,
  balanceOfUser,
  bankInfo,
  buyJoke,
  cashUser,
  createTopup,
  decideTopup,
  history,
  pendingTopups,
  setTopupMessage,
  transfer,
  updateBankSettings,
} from '../bank/bank.js';
import { badRequest, notFound } from '../errors.js';
import { displayName, getMessageRow, getUserRow, messageDTO } from '../serialize.js';
import { getSettings } from '../settings.js';
import { spinRoulette, spinSlots } from '../bank/casino.js';
import { announcePremium, redeemPromo } from '../premium.js';
import { toChat } from '../realtime.js';
import { chatDTO } from '../services/chats.js';
import { botSay, openSupport } from '../services/support.js';
import { rateLimit } from '../auth.js';
import { parse } from '../util.js';
import { txt } from '../strings.js';

export default async function bankRoutes(app: FastifyInstance) {
  // ---------- support ----------
  app.post('/api/support', { preHandler: requireAuth }, async (req) => chatDTO(openSupport(req.auth.user), req.auth.user));

  // ---------- PupsoBank ----------
  app.get('/api/bank', { preHandler: requireAuth }, async (req) => bankInfo(req.auth.user));

  app.get<{ Querystring: { offset?: string } }>('/api/bank/history', { preHandler: requireAuth }, async (req) =>
    history(req.auth.user, Math.max(0, Number(req.query.offset) || 0)),
  );

  app.post('/api/bank/transfer', { preHandler: requireAuth }, async (req) => {
    const body = parse(bankTransferSchema, req.body);
    const to = getUserRow(body.userId);
    if (!to) throw notFound(txt.errors.userNotFound);
    if (to.bot) throw badRequest(txt.errors.botAccount);
    const from = req.auth.user;
    const res = transfer(from, to, body.amount, body.message);
    botSay('bank', to, txt.bank.received(body.amount, from.username, body.message, balanceOfUser(to)));
    return res;
  });

  app.post('/api/bank/promo', { preHandler: requireAuth }, async (req) => {
    rateLimit(`promo:${req.auth.user.id}`, 10, 60_000);
    return activatePromo(req.auth.user, parse(bankPromoSchema, req.body).code);
  });

  /** "I sent the money": the admin gets a check with buttons in the support chat. */
  app.post('/api/bank/topup', { preHandler: requireAuth }, async (req) => {
    rateLimit(`topup:${req.auth.user.id}`, 10, 60 * 60_000);
    const { amount } = parse(bankTopupSchema, req.body);
    const u = req.auth.user;
    const topup = createTopup(u, amount);
    const text = getSettings().topupUrl
      ? txt.bank.topupCheckLink(displayName(u), u.username, amount)
      : txt.bank.topupCheck(displayName(u), u.username, amount, BANK_TOPUP_PHONE);
    const msg = botSay('support', cashUser(), text);
    setTopupMessage(topup.id, msg.id);
    // show the buttons on the message that is already out
    toChat(msg.chat_id, EV.messageEdit, messageDTO(getMessageRow(msg.id)!));
    return { id: topup.id };
  });

  /** ТимбаГрам Премиум: "Проверить оплату" sends the admin the same check as a top-up. */
  app.post('/api/premium/check', { preHandler: requireAuth }, async (req) => {
    rateLimit(`premium:${req.auth.user.id}`, 10, 60 * 60_000);
    const u = req.auth.user;
    const { premiumUrl, premiumPrice } = getSettings();
    const topup = createTopup(u, premiumPrice, 'premium');
    const msg = botSay('support', cashUser(), txt.premium.check(displayName(u), u.username, premiumPrice, premiumUrl ? null : BANK_TOPUP_PHONE));
    setTopupMessage(topup.id, msg.id);
    toChat(msg.chat_id, EV.messageEdit, messageDTO(getMessageRow(msg.id)!));
    return { id: topup.id };
  });

  /** ТимбаГрам Премиум by a promo code from the admin. */
  app.post('/api/premium/redeem', { preHandler: requireAuth }, async (req) => {
    rateLimit(`promo:${req.auth.user.id}`, 10, 10 * 60_000);
    const premiumUntil = redeemPromo(req.auth.user.id, parse(redeemPromoSchema, req.body).code);
    announcePremium(req.auth.user.id);
    return { premiumUntil };
  });

  // ---------- Казино (ТимбаГрам Премиум) ----------
  app.post('/api/casino/slots', { preHandler: requireAuth }, async (req) => {
    rateLimit(`casino:${req.auth.user.id}`, 120, 60_000);
    return spinSlots(req.auth.user, parse(casinoSlotsSchema, req.body).amount);
  });

  app.post('/api/casino/roulette', { preHandler: requireAuth }, async (req) => {
    rateLimit(`casino:${req.auth.user.id}`, 120, 60_000);
    return spinRoulette(req.auth.user, parse(casinoRouletteSchema, req.body) as RouletteBet);
  });

  app.post('/api/bank/joke', { preHandler: requireAuth }, async (req) => buyJoke(req.auth.user));

  app.post('/api/bank/ai', { preHandler: requireAuth }, async (req) => {
    rateLimit(`ai:${req.auth.user.id}`, 20, 60_000);
    const { question, history: turns } = parse(bankAiSchema, req.body);
    return askSmartTim(req.auth.user, question, turns);
  });

  // ---------- admin ----------
  app.get('/api/admin/bank', { preHandler: requireAdmin }, async () => adminOverview());

  app.get<{ Params: { id: string } }>('/api/admin/bank/accounts/:id', { preHandler: requireAdmin }, async (req) =>
    adminAccount(Number(req.params.id)),
  );

  app.get<{ Querystring: { userId?: string; offset?: string } }>('/api/admin/bank/ops', { preHandler: requireAdmin }, async (req) =>
    adminOps(Number(req.query.userId) || null, Math.max(0, Number(req.query.offset) || 0)),
  );

  app.put('/api/admin/bank/settings', { preHandler: requireAdmin }, async (req) =>
    updateBankSettings(parse(adminBankSettingsSchema, req.body)),
  );

  app.post('/api/admin/bank/give', { preHandler: requireAdmin }, async (req) => {
    const { userId, amount, set, reason, notify } = parse(adminBankGiveSchema, req.body);
    const res = adminGive(userId, amount, set, reason);
    if (notify && res.delta && !res.user.bot && res.user.id !== req.auth.user.id) {
      botSay('bank', res.user, txt.bank.adminChange(res.delta, reason, res.balance, set));
    }
    return { balance: res.balance };
  });

  app.post<{ Params: { id: string } }>('/api/admin/bank/accounts/:id/ban', { preHandler: requireAdmin }, async (req) => {
    const { banned } = parse(z.object({ banned: z.boolean() }), req.body);
    adminSetBanned(Number(req.params.id), banned);
    return { ok: true };
  });

  app.get('/api/admin/bank/topups', { preHandler: requireAdmin }, async () => pendingTopups());

  app.post<{ Params: { id: string; action: string } }>(
    '/api/admin/bank/topups/:id/:action',
    { preHandler: requireAdmin },
    async (req) => {
      if (req.params.action !== 'approve' && req.params.action !== 'reject') throw notFound(txt.errors.notFound);
      const approve = req.params.action === 'approve';
      const { topup, user, balance } = decideTopup(Number(req.params.id), approve);
      if (topup.message_id) {
        const row = getMessageRow(topup.message_id);
        if (row) toChat(row.chat_id, EV.messageEdit, messageDTO(row));
      }
      if (user && topup.kind === 'premium') {
        const fresh = getUserRow(user.id)!;
        botSay('bank', fresh, approve ? txt.premium.approved(txt.premium.until(fresh.premium_until!)) : txt.premium.rejected(topup.amount));
        if (approve) announcePremium(user.id);
      } else if (user) {
        botSay('bank', user, approve ? txt.bank.topupApproved(topup.amount, balance) : txt.bank.topupRejected(topup.amount));
      }
      return { status: topup.status };
    },
  );

  app.post('/api/admin/bank/promos', { preHandler: requireAdmin }, async (req) => {
    const { code, tcoins, maxUses } = parse(adminBankPromoSchema, req.body);
    adminCreatePromo(code, tcoins, maxUses);
    return { ok: true };
  });

  app.patch<{ Params: { code: string } }>('/api/admin/bank/promos/:code', { preHandler: requireAdmin }, async (req) => {
    adminUpdatePromo(req.params.code, parse(adminBankPromoPatchSchema, req.body));
    return { ok: true };
  });

  app.post<{ Params: { code: string } }>('/api/admin/bank/promos/:code/delete', { preHandler: requireAdmin }, async (req) => {
    adminDeletePromo(req.params.code);
    return { ok: true };
  });
}
