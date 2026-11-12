import type { AiEditRequest, ApiErrorBody, FileDTO } from '@timba/shared';
import { MAX_AI_TEXT_LENGTH } from '@timba/shared';
import { t } from '../strings';
import { rememberDeviceCookie } from './device';

/** Base URL of the server. Empty = same origin (web). Desktop builds can set VITE_API_URL. */
export const API_BASE: string = import.meta.env.VITE_API_URL ?? '';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public data: ApiErrorBody | null = null,
  ) {
    super(message);
  }
}

let errorHook: (e: ApiError) => void = () => {};
export function setApiErrorHook(fn: (e: ApiError) => void) {
  errorHook = fn;
}

export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_BASE + url, {
      method,
      credentials: 'include',
      // a FormData (a picture to upload) sets its own Content-Type with the boundary
      headers: body !== undefined && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {},
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', t.errors.network);
  }
  rememberDeviceCookie();
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as ApiErrorBody | null;
    const err = new ApiError(res.status, data?.error ?? 'error', data?.message ?? t.errors.http(res.status), data);
    errorHook(err);
    throw err;
  }
  return (await res.json()) as T;
}

export const get = <T>(url: string) => api<T>('GET', url);
export const post = <T>(url: string, body: unknown = {}) => api<T>('POST', url, body);
export const patch = <T>(url: string, body: unknown) => api<T>('PATCH', url, body);
export const put = <T>(url: string, body: unknown) => api<T>('PUT', url, body);
export const del = <T>(url: string) => api<T>('DELETE', url);

export const fileUrl = (
  id: string,
  opts: { thumb?: boolean; download?: boolean; preview?: boolean; avatar?: boolean; sticker?: 'small' | 'large' } = {},
) => {
  const q = opts.sticker
    ? `?sticker=${opts.sticker === 'small' ? 's' : '1'}`
    : opts.avatar
      ? '?avatar=1'
      : opts.thumb
        ? '?thumb=1'
        : opts.download
          ? '?download=1'
          : opts.preview
            ? '?preview=1'
            : '';
  return `${API_BASE}/api/files/${id}${q}`;
};

/** The picture of an admin's badge; `v` changes with the picture, so the browser may keep it for good. */
export const badgeUrl = (b: { id: number; v: number }) => `${API_BASE}/api/badges/${b.id}/image?v=${b.v}`;

export interface Upload {
  promise: Promise<FileDTO>;
  abort: () => void;
}

export function uploadFile(
  file: File,
  opts: { asFile?: boolean; as?: 'voice' | 'round'; meta?: Record<string, string | number | undefined> } = {},
  onProgress?: (p: number) => void,
): Upload {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<FileDTO>((resolve, reject) => {
    const fd = new FormData();
    if (opts.asFile) fd.append('asFile', '1');
    if (opts.as) fd.append('as', opts.as);
    for (const [k, v] of Object.entries(opts.meta ?? {})) if (v) fd.append(k, String(v));
    fd.append('file', file, file.name);
    xhr.open('POST', `${API_BASE}/api/files`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let data: any = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else {
        const err = new ApiError(xhr.status, data?.error ?? 'error', data?.message ?? t.errors.upload, data);
        errorHook(err);
        reject(err);
      }
    };
    xhr.onerror = () => reject(new ApiError(0, 'network', t.errors.uploadNetwork));
    xhr.onabort = () => reject(new ApiError(0, 'aborted', t.errors.uploadAborted));
    xhr.send(fd);
  });
  return { promise, abort: () => xhr.abort() };
}

/** Read incremental JSON records; cancellation closes both browser and provider streams. */
export async function streamEdit(body: AiEditRequest, onDelta: (text: string) => void, signal: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(API_BASE + '/api/ai/edit', { method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  } catch (e) { if (signal.aborted) throw e; throw new ApiError(0, 'network', t.errors.network); }
  rememberDeviceCookie();
  if (!res.ok) {
    const data = await res.json().catch(() => null) as ApiErrorBody | null;
    const error = new ApiError(res.status, data?.error ?? 'error', data?.message ?? t.errors.http(res.status), data);
    errorHook(error); throw error;
  }
  if (!res.body) throw new Error(t.enhance.aiFailed);
  const reader = res.body.getReader(); const decoder = new TextDecoder(); let buffer = '', done = false, length = 0;
  try {
    while (!done) {
      signal.throwIfAborted();
      const chunk = await reader.read(); buffer += decoder.decode(chunk.value, { stream: !chunk.done });
      if (buffer.length > 65_536) throw new Error(t.enhance.aiFailed);
      if (chunk.done) buffer += '\n';
      let end: number;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 1); if (!line.trim()) continue;
        let item: { delta?: unknown; done?: unknown; error?: unknown };
        try { item = JSON.parse(line); } catch { throw new Error(t.enhance.aiFailed); }
        if (!item || typeof item !== 'object') throw new Error(t.enhance.aiFailed);
        if (item.error) throw new Error(typeof item.error === 'string' ? item.error : t.enhance.aiFailed);
        if (item.delta != null) {
          if (typeof item.delta !== 'string') throw new Error(t.enhance.aiFailed);
          length += item.delta.length;
          if (length > MAX_AI_TEXT_LENGTH) throw new Error(t.enhance.aiFailed);
          onDelta(item.delta);
        }
        if (item.done === true) { done = true; break; }
      }
      if (chunk.done) break;
    }
    if (!done || !length) throw new Error(t.enhance.aiFailed);
  } finally { await reader.cancel().catch(() => {}); }
}
