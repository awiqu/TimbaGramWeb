import type { FastifyInstance } from 'fastify';
import { autopostSchema, autopostChannelSchema } from '@timba/shared';
import { z } from 'zod';
import { db } from '../db.js';
import { requireAdminPerm } from '../auth.js';
import { txt } from '../strings.js';
import { badRequest, conflict } from '../errors.js';
import { assertFetchable } from '../linkPreview.js';
import type { ChatRow } from '../permissions.js';
import { parse, intParam } from '../util.js';
import { article, discover } from '../services/articles.js';
import { broadcastChat } from '../services/chats.js';
import { eligible, requireChannel, run, scheduler, source, picture } from '../services/autopost.js';

export default async function autopost(app: FastifyInstance) {
  app.addHook('preHandler', requireAdminPerm('chats'));
  app.addHook('onClose', scheduler());
  app.get('/', async (req) => {
    const chats = db
      .prepare(
        "SELECT c.* FROM chats c JOIN chat_members m ON c.id=m.chat_id WHERE m.user_id=? AND c.type='channel' ORDER BY c.title",
      )
      .all(req.auth.user.id) as ChatRow[];
    return chats
      .filter((c) => eligible(c, req.auth.user))
      .map((c) => {
        const settings = db.prepare('SELECT * FROM autopost_channels WHERE chat=?').get(c.id) as
          { enabled: number; silent: number; start_hour: number; end_hour: number } | undefined;
        const sources = db
          .prepare(
            "SELECT id,config,(SELECT COUNT(*) FROM autopost_items WHERE source=s.id AND status='sent') AS count FROM autopost_sources s WHERE chat=?",
          )
          .all(c.id) as { id: number; config: string; count: number }[];
        return {
          chat: c.id,
          title: c.title,
          articleLimit: c.article_limit,
          enabled: settings?.enabled !== 0,
          silent: !!settings?.silent,
          start_hour: settings?.start_hour ?? 0,
          end_hour: settings?.end_hour ?? 24,
          sources: sources.map((s) => ({
            ...s,
            config: JSON.parse(s.config),
            logs: db
              .prepare('SELECT stamp,result FROM autopost_logs WHERE source=? ORDER BY id DESC LIMIT 10')
              .all(s.id),
          })),
        };
      });
  });
  app.put('/channels/:chat', async (req) => {
    const chat = intParam((req.params as { chat: string }).chat);
    requireChannel(chat, req.auth.user);
    const c = parse(autopostChannelSchema, req.body);
    db.prepare(
      'INSERT INTO autopost_channels VALUES(?,?,?,?,?) ON CONFLICT(chat) DO UPDATE SET enabled=excluded.enabled,silent=excluded.silent,start_hour=excluded.start_hour,end_hour=excluded.end_hour',
    ).run(chat, +c.enabled, +c.silent, c.start_hour, c.end_hour);
    if (c.articleLimit !== undefined) {
      db.prepare('UPDATE chats SET article_limit=? WHERE id=?').run(c.articleLimit, chat);
      broadcastChat(chat);
    }
    return { ok: true };
  });
  let previews = 0;
  app.post('/preview', async (req) => {
    const c = parse(autopostSchema, req.body);
    if (previews >= 2) throw conflict(txt.auto.busy);
    previews++;
    try {
      const list = await discover(c);
      const { parts, allowed } = await article(c, list[0].url);
      let remaining = 8;
      for (const part of parts)
        for (const [i, url] of part.images.entries()) {
          part.images[i] =
            remaining-- > 0 ? 'data:image/webp;base64,' + (await picture(url, 360)).data.toString('base64') : '';
        }
      return { urls: list.slice(0, 5).map((x) => x.url), parts, allowed };
    } catch (e) {
      throw badRequest(String(e).slice(0, 250));
    } finally {
      previews--;
    }
  });
  app.post('/sources', async (req) => {
    const { chat, id, config } = parse(
      z.object({ chat: z.number().int(), id: z.number().int().optional(), config: autopostSchema }),
      req.body,
    );
    requireChannel(chat, req.auth.user);
    try {
      assertFetchable(new URL(config.url));
    } catch (e) {
      throw badRequest(String(e));
    }
    const value = JSON.stringify(config);
    if (id) {
      const old = source(id);
      if (old.chat !== chat) throw badRequest('channel');
      const reset = JSON.parse(old.config).url !== config.url;
      db.transaction(() => {
        if (reset) db.prepare("DELETE FROM autopost_items WHERE source=? AND status!='sent'").run(id);
        db.prepare('UPDATE autopost_sources SET config=?,actor=?,ready=?,due=0,failures=0 WHERE id=?').run(
          value,
          req.auth.user.id,
          reset ? 0 : old.ready,
          id,
        );
      })();
      return { id };
    }
    db.prepare('INSERT OR IGNORE INTO autopost_channels(chat) VALUES(?)').run(chat);
    return {
      id: Number(
        db
          .prepare('INSERT INTO autopost_sources(chat,actor,config) VALUES(?,?,?)')
          .run(chat, req.auth.user.id, value).lastInsertRowid,
      ),
    };
  });
  app.post('/run', async (req) => {
    const { id, history } = parse(
      z.object({
        id: z.number().int(),
        history: z.union([z.literal(0), z.literal(1), z.literal(5), z.literal(10)]).default(0),
      }),
      req.body,
    );
    const s = source(id);
    requireChannel(s.chat, req.auth.user);
    return { result: await run(s, true, history) };
  });
  app.delete('/sources/:id', async (req) => {
    const s = source(intParam((req.params as { id: string }).id));
    requireChannel(s.chat, req.auth.user);
    db.transaction(() => {
      db.prepare("DELETE FROM autopost_items WHERE source=? AND status!='sent'").run(s.id);
      db.prepare('DELETE FROM autopost_sources WHERE id=?').run(s.id);
    })();
    return { ok: true };
  });
}
