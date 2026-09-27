import {
  adminBankGiveSchema,
  adminBankPromoSchema,
  bankAiSchema,
  bankPromoSchema,
  bankTransferSchema,
} from '@timba/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAdmin, requireAuth } from '../auth.js';
import {
  activatePromo,
  adminCreatePromo,
  adminDeletePromo,
  adminGive,
  adminOverview,
  adminSetBanned,
  askSmartTim,
  balanceOfUser,
  bankInfo,
  buyJoke,
  history,
  transfer,
} from '../bank/bank.js';
import { badRequest, notFound } from '../errors.js';
import { getUserRow } from '../serialize.js';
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

  app.post('/api/bank/joke', { preHandler: requireAuth }, async (req) => buyJoke(req.auth.user));

  app.post('/api/bank/ai', { preHandler: requireAuth }, async (req) => {
    rateLimit(`ai:${req.auth.user.id}`, 20, 60_000);
    const { question, history: turns } = parse(bankAiSchema, req.body);
    return askSmartTim(req.auth.user, question, turns);
  });

  // ---------- admin ----------
  app.get('/api/admin/bank', { preHandler: requireAdmin }, async () => adminOverview());

  app.post('/api/admin/bank/give', { preHandler: requireAdmin }, async (req) => {
    const { accountId, amount, reason } = parse(adminBankGiveSchema, req.body);
    const res = adminGive(accountId, amount, reason);
    const user = res.userId ? getUserRow(res.userId) : undefined;
    if (user && !user.bot) botSay('bank', user, txt.bank.adminChange(amount, reason, res.balance));
    return { balance: res.balance };
  });

  app.post<{ Params: { id: string } }>('/api/admin/bank/accounts/:id/ban', { preHandler: requireAdmin }, async (req) => {
    const { banned } = parse(z.object({ banned: z.boolean() }), req.body);
    adminSetBanned(Number(req.params.id), banned);
    return { ok: true };
  });

  app.post('/api/admin/bank/promos', { preHandler: requireAdmin }, async (req) => {
    const { code, tcoins, maxUses } = parse(adminBankPromoSchema, req.body);
    adminCreatePromo(code, tcoins, maxUses);
    return { ok: true };
  });

  app.post<{ Params: { code: string } }>('/api/admin/bank/promos/:code/delete', { preHandler: requireAdmin }, async (req) => {
    adminDeletePromo(req.params.code);
    return { ok: true };
  });
}
