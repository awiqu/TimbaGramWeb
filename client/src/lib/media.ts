import type { FileDTO } from '@timba/shared';
import { post } from './api';

/** Photos and videos are made smaller in the browser before they are sent: the upload is what takes the time. */

const MAX_SIDE = 2048;
/** a photo that is small already is sent as it is */
const KEEP_BELOW = 400 * 1024;
const JPEG_QUALITY = 0.85;

function canvasBlob(cv: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => cv.toBlob(resolve, type, quality));
}

/** Does a picture have see-through parts? A 32×32 sample of it tells. */
function hasAlpha(bmp: ImageBitmap): boolean {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 32;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(bmp, 0, 0, 32, 32);
  const px = ctx.getImageData(0, 0, 32, 32).data;
  for (let i = 3; i < px.length; i += 4) if (px[i]! < 250) return true;
  return false;
}

/** Two pictures at a time: once decoded a camera photo takes tens of MB, and ten of them at once would choke a phone. */
const SLOTS = 2;
let busy = 0;
const waiting: (() => void)[] = [];
async function inTurn<T>(job: () => Promise<T>): Promise<T> {
  // a finished job hands its place straight to the next in line
  if (busy >= SLOTS) await new Promise<void>((resolve) => waiting.push(resolve));
  else busy++;
  try {
    return await job();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else busy--;
  }
}

/**
 * Shrinks a camera photo to at most 2048 px on the long side and re-encodes it: a 6 MB picture becomes
 * 300–600 KB. The turn of the phone is applied, the GPS tags go away. Whatever cannot be improved
 * (GIF, WebP, a picture that is small already, a failure) is returned untouched.
 */
export function compressImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png)$/.test(file.type) || typeof createImageBitmap !== 'function') return Promise.resolve(file);
  return inTurn(() => shrink(file));
}

async function shrink(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const png = file.type === 'image/png';
    if (k === 1 && file.size < (png ? KEEP_BELOW * 3 : KEEP_BELOW)) {
      bmp.close();
      return file;
    }
    // a PNG with see-through parts stays a PNG; everything else becomes a JPEG
    const keepPng = png && hasAlpha(bmp);
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(bmp.width * k));
    cv.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = cv.getContext('2d');
    if (!ctx) {
      bmp.close();
      return file;
    }
    if (!keepPng) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cv.width, cv.height);
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    bmp.close();
    const type = keepPng ? 'image/png' : 'image/jpeg';
    const blob = await canvasBlob(cv, type, JPEG_QUALITY);
    // a resized picture is smaller whatever the encoder did; an untouched size must really shrink
    if (!blob || blob.type !== type || (k === 1 && blob.size >= file.size)) return file;
    const name = file.name.replace(/\.[^.]+$/, '') || 'photo';
    return new File([blob], `${name}.${keepPng ? 'png' : 'jpg'}`, { type, lastModified: file.lastModified });
  } catch {
    return file;
  }
}

export type VideoInfo = {
  width?: number;
  height?: number;
  duration?: number;
  /** a small JPEG of an early frame, "data:image/jpeg;base64,…" */
  poster?: string;
};

/** Width, height and length of a local video, and a frame to show before it is opened. */
export function videoInfo(file: File): Promise<VideoInfo> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    let info: VideoInfo = {};
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
      resolve(info);
    };
    // metadata alone is quick; the frame may take longer, but must not hold the upload back for long
    const timer = setTimeout(done, 5000);
    v.preload = 'auto';
    v.muted = true;
    v.playsInline = true;
    v.onerror = done;
    v.onloadedmetadata = () => {
      info = { width: v.videoWidth, height: v.videoHeight, duration: Number.isFinite(v.duration) ? v.duration : undefined };
      // a moment into the video: the very first frame is often black
      v.currentTime = Math.min(1, (v.duration || 1) * 0.1);
    };
    v.onseeked = () => {
      try {
        const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(v.videoWidth * k));
        cv.height = Math.max(1, Math.round(v.videoHeight * k));
        cv.getContext('2d')?.drawImage(v, 0, 0, cv.width, cv.height);
        info.poster = cv.toDataURL('image/jpeg', 0.72);
      } catch {
        /* no frame: the chat falls back to the video itself */
      }
      done();
    };
    v.src = url;
  });
}

/** Tells the server what the browser found out about a video that is already up (best effort: the video is fine without it). */
export async function addVideoMeta(file: FileDTO, info: VideoInfo): Promise<FileDTO> {
  // what the browser could not read (a size of 0 for a codec it does not play) is left out
  const body: VideoInfo = {};
  if (info.width && info.height) Object.assign(body, { width: Math.round(info.width), height: Math.round(info.height) });
  if (info.duration && info.duration < 86400) body.duration = info.duration;
  if (info.poster) body.poster = info.poster;
  if (!Object.keys(body).length) return file;
  try {
    return await post<FileDTO>(`/api/files/${file.id}/meta`, body);
  } catch {
    return file;
  }
}
