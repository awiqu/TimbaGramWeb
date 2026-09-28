import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { FileKind } from '@timba/shared';
import { ROUND_MAX_SECONDS, VOICE_MAX_SECONDS, waveformSchema } from '@timba/shared';
import type { FastifyRequest } from 'fastify';
import { nanoid } from 'nanoid';
import sharp from 'sharp';
import { uploadsDir } from '../config.js';
import { db, now } from '../db.js';
import { isAdmin } from '../auth.js';
import { HttpError, badRequest, forbidden } from '../errors.js';
import { type FileRow, type UserRow, fileDTO } from '../serialize.js';
import { getSettings } from '../settings.js';
import { uploadLimitMb } from '../premium.js';
import { txt } from '../strings.js';

const PHOTO_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const VIDEO_MIME = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg']);
const AUDIO_MIME = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/aac', 'audio/x-m4a', 'audio/wav']);
/** "audio/webm;codecs=opus" -> "audio/webm" */
const baseMime = (m: string) => m.split(';')[0]!.trim().toLowerCase();

function fieldValue(fields: Record<string, unknown>, name: string): string | undefined {
  const f = fields[name] as { value?: unknown } | undefined;
  return f && typeof f.value === 'string' ? f.value : undefined;
}

export async function saveUpload(req: FastifyRequest, user: UserRow) {
  if (!getSettings().uploadsEnabled && !isAdmin(user)) throw forbidden(txt.errors.uploadsOff);
  const maxMb = uploadLimitMb(user);
  const maxBytes = maxMb * 1024 * 1024;
  const part = await req.file({ limits: { fileSize: maxBytes, files: 1 } });
  if (!part) throw badRequest(txt.errors.noFile);

  const id = nanoid(21);
  const ext = path
    .extname(part.filename || '')
    .toLowerCase()
    .replace(/[^.a-z0-9]/g, '')
    .slice(0, 10);
  const month = new Date().toISOString().slice(0, 7);
  const dir = path.join(uploadsDir(), month);
  fs.mkdirSync(dir, { recursive: true });
  const rel = `${month}/${id}${ext}`;
  const abs = path.join(uploadsDir(), rel);

  await pipeline(part.file, fs.createWriteStream(abs));
  if (part.file.truncated) {
    fs.rmSync(abs, { force: true });
    throw new HttpError(413, 'too_large', txt.errors.fileLargerThan(maxMb));
  }
  const size = fs.statSync(abs).size;
  const asFile = fieldValue(part.fields, 'asFile') === '1';
  const as = fieldValue(part.fields, 'as');
  const mime = baseMime(part.mimetype || 'application/octet-stream');

  let kind: FileKind = 'file';
  if (as === 'voice' && (AUDIO_MIME.has(mime) || mime === 'video/webm')) kind = 'voice';
  else if (as === 'round' && VIDEO_MIME.has(mime)) kind = 'round';
  else if (!asFile && PHOTO_MIME.has(mime)) kind = 'photo';
  else if (!asFile && VIDEO_MIME.has(mime)) kind = 'video';

  let width: number | null = null;
  let height: number | null = null;
  let duration: number | null = null;
  let thumbRel: string | null = null;
  let waveform: string | null = null;

  if (kind === 'photo') {
    try {
      const img = sharp(abs, { animated: false }).rotate();
      const meta = await sharp(abs).metadata();
      const swap = (meta.orientation ?? 1) >= 5;
      width = (swap ? meta.height : meta.width) ?? null;
      height = (swap ? meta.width : meta.height) ?? null;
      if (mime !== 'image/gif') {
        thumbRel = `${month}/${id}_t.webp`;
        await img
          .resize(720, 720, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80 })
          .toFile(path.join(uploadsDir(), thumbRel));
      }
    } catch {
      kind = 'file';
      thumbRel = null;
    }
  } else if (kind === 'video' || kind === 'round' || kind === 'voice') {
    const num = (n: string) => {
      const v = Number(fieldValue(part.fields, n));
      return Number.isFinite(v) && v > 0 ? v : null;
    };
    width = kind === 'voice' ? null : num('width');
    height = kind === 'voice' ? null : num('height');
    duration = num('duration');
    if (duration && kind === 'voice') duration = Math.min(duration, VOICE_MAX_SECONDS);
    if (duration && kind === 'round') duration = Math.min(duration, ROUND_MAX_SECONDS);
    if (kind === 'voice') {
      try {
        const w = waveformSchema.safeParse(JSON.parse(fieldValue(part.fields, 'waveform') ?? 'null'));
        if (w.success) waveform = JSON.stringify(w.data);
      } catch {
        /* no waveform */
      }
    }
  }

  const name = (part.filename || `file${ext}`).slice(0, 200);
  db.prepare(
    `INSERT INTO files (id, uploader_id, kind, path, thumb_path, mime, size, name, width, height, duration, waveform, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, user.id, kind, rel, thumbRel, mime, size, name, width, height, duration, waveform, now());
  return fileDTO(db.prepare('SELECT * FROM files WHERE id = ?').get(id) as FileRow);
}

export function getFile(id: string): FileRow | undefined {
  return db.prepare('SELECT * FROM files WHERE id = ?').get(id) as FileRow | undefined;
}

export function requireOwnPhoto(fileId: string, user: UserRow) {
  const f = getFile(fileId);
  if (!f || f.kind !== 'photo' || f.uploader_id !== user.id) throw badRequest(txt.errors.imageRequired);
  return f;
}

export function uploadsBytes(): number {
  return (db.prepare('SELECT COALESCE(SUM(size), 0) s FROM files').get() as { s: number }).s;
}
