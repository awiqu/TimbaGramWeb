import type { AdminBotDTO, BotInfoDTO } from '@timba/shared';
import { botCallbackSchema } from '@timba/shared';
import type { FastifyInstance } from 'fastify';
import { rateLimit, requireAdmin, requireAuth } from '../auth.js';
import { db } from '../db.js';
import { notFound } from '../errors.js';
import { requireView } from '../permissions.js';
import { type UserRow, getUserRow, userDTO } from '../serialize.js';
import { deleteBot, revokeToken } from '../bots/manage.js';
import { type BotRow, botCommands, botInfoDTO, botInfoOf, botMembers, getBot } from '../bots/store.js';
import { pressButton } from '../bots/updates.js';
import { intParam, parse } from '../util.js';
import { txt } from '../strings.js';

/** What the app asks about bots: their profile and commands, a press of a button, and the admin's list. */
export default async function botRoutes(app: FastifyInstance) {
  app.get<{ Params: { id: string } }>('/api/bots/:id', { preHandler: requireAuth }, async (req): Promise<BotInfoDTO> => {
    const info = botInfoOf(intParam(req.params.id));
    if (!info) throw notFound();
    return info;
  });

  /** The bots of a group: the «Меню» of the chat lists their commands. */
  app.get<{ Params: { id: string } }>('/api/chats/:id/bots', { preHandler: requireAuth }, async (req): Promise<BotInfoDTO[]> => {
    const chat = requireView(intParam(req.params.id), req.auth.user);
    return botMembers(chat.id).flatMap((b) => {
      const u = getUserRow(b.user_id);
      return u ? [botInfoDTO(b, u)] : [];
    });
  });

  /** A press of a button under a message: the bot gets a callback query, the answer comes as an event. */
  app.post<{ Params: { id: string } }>('/api/messages/:id/callback', { preHandler: requireAuth }, async (req) => {
    rateLimit(`callback:${req.auth.user.id}`, 40, 10_000);
    const { data } = parse(botCallbackSchema, req.body);
    return pressButton(req.auth.user, intParam(req.params.id), data);
  });

  // ---------- admin ----------

  const adminDTO = (bot: BotRow, user: UserRow): AdminBotDTO => ({
    user: userDTO(user, { self: true }),
    owner: bot.owner_id && getUserRow(bot.owner_id) ? userDTO(getUserRow(bot.owner_id)!, { self: true }) : null,
    builtin: bot.builtin,
    commands: botCommands(bot).length,
    canJoinGroups: !!bot.can_join_groups,
    createdAt: bot.created_at,
    pending: (db.prepare('SELECT COUNT(*) c FROM bot_updates WHERE bot_id = ?').get(bot.user_id) as { c: number }).c,
    webhook: !!bot.webhook_url,
  });

  app.get('/api/admin/bots', { preHandler: requireAdmin }, async (): Promise<AdminBotDTO[]> => {
    const rows = db.prepare('SELECT * FROM bots ORDER BY builtin IS NULL, created_at DESC').all() as BotRow[];
    return rows.flatMap((b) => {
      const u = getUserRow(b.user_id);
      return u ? [adminDTO(b, u)] : [];
    });
  });

  app.delete<{ Params: { id: string } }>('/api/admin/bots/:id', { preHandler: requireAdmin }, async (req) => {
    const bot = getBot(intParam(req.params.id));
    if (!bot) throw notFound();
    // @BotFather and @testbot are part of the messenger
    if (bot.builtin) throw notFound(txt.bots.builtinKept);
    deleteBot(bot);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/admin/bots/:id/revoke', { preHandler: requireAdmin }, async (req) => {
    const bot = getBot(intParam(req.params.id));
    if (!bot || bot.builtin) throw notFound();
    revokeToken(bot);
    return { ok: true };
  });
}
