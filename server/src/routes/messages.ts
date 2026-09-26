import { deleteMessagesSchema, editMessageSchema, forwardSchema, sendMessageSchema } from '@timba/shared';
import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../auth.js';
import { requireView } from '../permissions.js';
import { deleteMessages, editMessage, forwardMessages, listMessages, sendMessage } from '../services/messages.js';
import { intParam, optInt, parse } from '../util.js';

export default async function messageRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get<{ Params: { id: string }; Querystring: { before?: string; after?: string; limit?: string } }>(
    '/api/chats/:id/messages',
    async (req) => {
      const chat = requireView(intParam(req.params.id), req.auth.user);
      return listMessages(chat.id, req.auth.user, {
        before: optInt(req.query.before),
        after: optInt(req.query.after),
        limit: optInt(req.query.limit),
      });
    },
  );

  app.post<{ Params: { id: string } }>('/api/chats/:id/messages', async (req) => {
    const body = parse(sendMessageSchema, req.body);
    return sendMessage(intParam(req.params.id), req.auth.user, body);
  });

  app.patch<{ Params: { id: string } }>('/api/messages/:id', async (req) => {
    const { text } = parse(editMessageSchema, req.body);
    return editMessage(intParam(req.params.id), req.auth.user, text);
  });

  app.post('/api/messages/delete', async (req) => {
    const { ids, forAll } = parse(deleteMessagesSchema, req.body);
    deleteMessages(ids, req.auth.user, forAll);
    return { ok: true };
  });

  app.post('/api/messages/forward', async (req) => {
    const { ids, fromChatId, toChatId } = parse(forwardSchema, req.body);
    return forwardMessages(ids, fromChatId, toChatId, req.auth.user);
  });
}
