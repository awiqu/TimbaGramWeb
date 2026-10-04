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
import { queueVideo } from './video.js';

export const PHOTO_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
export const VIDEO_MIME = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg']);
export const AUDIO_MIME = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/aac', 'audio/x-m4a', 'audio/wav']);
/** "audio/webm;codecs=opus" -> "audio/webm" */
const baseMime = (m: string) => m.split(';')[0]!.trim().toLowerCase();

function fieldValue(fields: Record<string, unknown>, name: string): string | undefined {
  const f = fields[name] as { value?: unknown } | undefined;
  return f && typeof f.value === 'string' ? f.value : undefined;
}

/** A file already on the disk that no row of "files" knows yet. */
export interface PendingUpload {
  id: string;
  /** relative to the uploads folder */
  rel: string;
  abs: string;
  month: string;
  ext: string;
  name: string;
  mime: string;
  size: number;
  /** a row was made from it */
  used?: boolean;
}

/** How the file is meant to be shown. */
export interface RegisterOptions {
  asFile?: boolean;
  as?: string;
  width?: number | null;
  height?: number | null;
  duration?: number | null;
  /** a frame of a video: "data:image/jpeg;base64,…" */
  poster?: string;
  /** JSON of WAVEFORM_BARS levels */
  waveform?: string;
}

/** Where a new upload goes: <month>/<id><ext>. */
export function newUploadPath(filename: string) {
  const id = nanoid(21);
  const ext = path
    .extname(filename || '')
    .toLowerCase()
    .replace(/[^.a-z0-9]/g, '')
    .slice(0, 10);
  const month = new Date().toISOString().slice(0, 7);
  fs.mkdirSync(path.join(uploadsDir(), month), { recursive: true });
  const rel = `${month}/${id}${ext}`;
  return { id, ext, month, rel, abs: path.join(uploadsDir(), rel) };
}

/** Writes an incoming stream to the disk; a file over `maxMb` is thrown away. */
export async function writeUpload(
  file: NodeJS.ReadableStream & { truncated?: boolean },
  filename: string,
  mimetype: string,
  maxMb: number,
): Promise<PendingUpload> {
  const dest = newUploadPath(filename);
  await pipeline(file, fs.createWriteStream(dest.abs));
  if (file.truncated) {
    fs.rmSync(dest.abs, { force: true });
    throw new HttpError(413, 'too_large', txt.errors.fileLargerThan(maxMb));
  }
  return {
    id: dest.id,
    rel: dest.rel,
    abs: dest.abs,
    month: dest.month,
    ext: dest.ext,
    name: (filename || `file${dest.ext}`).slice(0, 200),
    mime: baseMime(mimetype || 'application/octet-stream'),
    size: fs.statSync(dest.abs).size,
  };
}

export async function saveUpload(req: FastifyRequest, user: UserRow) {
  if (!getSettings().uploadsEnabled && !isAdmin(user)) throw forbidden(txt.errors.uploadsOff);
  const maxMb = uploadLimitMb(user);
  const maxBytes = maxMb * 1024 * 1024;
  const part = await req.file({ limits: { fileSize: maxBytes, files: 1 } });
  if (!part) throw badRequest(txt.errors.noFile);
  const pending = await writeUpload(part.file, part.filename, part.mimetype, maxMb);
  const num = (n: string) => {
    const v = Number(fieldValue(part.fields, n));
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  const row = await registerFile(user, pending, {
    asFile: fieldValue(part.fields, 'asFile') === '1',
    as: fieldValue(part.fields, 'as'),
    width: num('width'),
    height: num('height'),
    duration: num('duration'),
    poster: fieldValue(part.fields, 'poster'),
    waveform: fieldValue(part.fields, 'waveform'),
  });
  return fileDTO(row);
}

/** What kind of file it turned out to be (the thumbnail of a photo, the size of a video…) and the row for it. */
export async function registerFile(user: UserRow, up: PendingUpload, o: RegisterOptions): Promise<FileRow> {
  const { id, month, rel, abs, size, mime, name } = up;
  let kind: FileKind = 'file';
  if (o.as === 'voice' && (AUDIO_MIME.has(mime) || mime === 'video/webm')) kind = 'voice';
  else if (o.as === 'round' && VIDEO_MIME.has(mime)) kind = 'round';
  else if (!o.asFile && PHOTO_MIME.has(mime)) kind = 'photo';
  else if (!o.asFile && VIDEO_MIME.has(mime)) kind = 'video';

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
    width = kind === 'voice' ? null : (o.width ?? null);
    height = kind === 'voice' ? null : (o.height ?? null);
    duration = o.duration ?? null;
    if (duration && kind === 'voice') duration = Math.min(duration, VOICE_MAX_SECONDS);
    if (duration && kind === 'round') duration = Math.min(duration, ROUND_MAX_SECONDS);
    if (kind === 'video') thumbRel = await savePoster(o.poster, month, id);
    if (kind === 'voice') {
      try {
        const w = waveformSchema.safeParse(JSON.parse(o.waveform ?? 'null'));
        if (w.success) waveform = JSON.stringify(w.data);
      } catch {
        /* no waveform */
      }
    }
  }

  db.prepare(
    `INSERT INTO files (id, uploader_id, kind, path, thumb_path, mime, size, name, width, height, duration, waveform, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, user.id, kind, rel, thumbRel, mime, size, name, width, height, duration, waveform, now());
  up.used = true;
  if (kind === 'video') queueVideo(id);
  return db.prepare('SELECT * FROM files WHERE id = ?').get(id) as FileRow;
}

/** The first frame of a video, which the browser cut out before the upload ("data:image/jpeg;base64,…"). */
async function savePoster(dataUrl: string | undefined, month: string, id: string): Promise<string | null> {
  const m = dataUrl && dataUrl.length < 600_000 ? /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl) : null;
  if (!m) return null;
  try {
    const rel = `${month}/${id}_t.webp`;
    // sharp decodes and re-encodes it: whatever was sent, only a picture is left
    await sharp(Buffer.from(m[1]!, 'base64'))
      .resize(720, 720, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(path.join(uploadsDir(), rel));
    return rel;
  } catch {
    return null;
  }
}

/** A photo as big as the viewer needs: a few hundred KB instead of the several MB the camera made. */
const PREVIEW_SIDE = 1920;
const previews = new Map<string, Promise<string | null>>();

/** Path of the viewer-sized copy of a photo, made on first request (null: the original is small enough). */
export function previewPath(f: FileRow): Promise<string | null> {
  if (f.kind !== 'photo' || f.mime === 'image/gif' || f.mime === 'image/webp') return Promise.resolve(null);
  const parsed = path.parse(f.path);
  const rel = path.posix.join(parsed.dir, `${parsed.name}_p.webp`);
  const abs = path.join(uploadsDir(), rel);
  if (fs.existsSync(abs)) return Promise.resolve(rel);
  if (f.size < 350 * 1024 && Math.max(f.width ?? 0, f.height ?? 0) <= PREVIEW_SIDE) return Promise.resolve(null);
  let job = previews.get(f.id);
  if (!job) {
    const tmp = `${abs}.${process.pid}.tmp`;
    job = sharp(path.join(uploadsDir(), f.path), { animated: false })
      .rotate()
      .resize(PREVIEW_SIDE, PREVIEW_SIDE, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toFile(tmp)
      .then(() => {
        fs.renameSync(tmp, abs);
        return rel;
      })
      .catch(() => {
        fs.rmSync(tmp, { force: true });
        return null;
      })
      .finally(() => previews.delete(f.id));
    previews.set(f.id, job);
  }
  return job;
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
