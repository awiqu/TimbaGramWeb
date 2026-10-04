import type { FastifyInstance } from 'fastify';
import { rateLimit, requireAuth } from '../auth.js';
import { uploadsDir } from '../config.js';
import { notFound } from '../errors.js';
import { getFile, previewPath, saveUpload } from '../services/files.js';
import { txt } from '../strings.js';

export default async function fileRoutes(app: FastifyInstance) {
  app.post('/api/files', { preHandler: requireAuth }, async (req) => {
    rateLimit(`upload:${req.auth.user.id}`, 40, 60_000);
    return saveUpload(req, req.auth.user);
  });

  app.get<{ Params: { id: string }; Querystring: { thumb?: string; download?: string; preview?: string } }>(
    '/api/files/:id',
    { preHandler: requireAuth },
    async (req, reply) => {
      const f = getFile(req.params.id);
      if (!f) throw notFound(txt.errors.fileNotFound);
      const useThumb = req.query.thumb === '1' && f.thumb_path;
      // the viewer asks for a copy that fits a screen; the original stays for "download"
      const preview = !useThumb && req.query.preview === '1' ? await previewPath(f) : null;
      const rel = useThumb ? f.thumb_path! : (preview ?? f.path);
      const attachment = f.kind === 'file' || req.query.download === '1';
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Cache-Control', 'private, max-age=31536000, immutable');
      reply.header(
        'Content-Disposition',
        `${attachment ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      );
      if (useThumb || preview) reply.type('image/webp');
      else if (f.kind !== 'file') reply.type(f.mime);
      else reply.type('application/octet-stream');
      return reply.sendFile(rel, uploadsDir());
    },
  );
}
