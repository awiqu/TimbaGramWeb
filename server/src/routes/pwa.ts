import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { config } from '../config.js';
import { notFound } from '../errors.js';

const SIZES = new Set([72, 192, 512]);
const cache = new Map<number, Buffer>();

function logoPath(): string | null {
  const candidates = [
    path.join(config.publicDir, 'logo.svg'),
    path.resolve(import.meta.dirname, '../../../client/public/logo.svg'),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

/** PNG icons rendered from logo.svg — notifications and home-screen icons need raster images. */
export default async function pwaRoutes(app: FastifyInstance) {
  app.get<{ Params: { size: string } }>('/api/icon/:size', async (req, reply) => {
    const size = Number.parseInt(req.params.size, 10);
    const logo = logoPath();
    if (!SIZES.has(size) || !logo) throw notFound();
    let png = cache.get(size);
    if (!png) {
      png = await sharp(logo, { density: Math.ceil((72 * size) / 64) }).resize(size, size).png().toBuffer();
      cache.set(size, png);
    }
    reply.header('Cache-Control', 'public, max-age=86400');
    return reply.type('image/png').send(png);
  });
}
