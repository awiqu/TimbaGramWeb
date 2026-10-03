import type { ApiErrorBody, FileDTO } from '@timba/shared';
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

export const fileUrl = (id: string, opts: { thumb?: boolean; download?: boolean } = {}) => {
  const q = opts.thumb ? '?thumb=1' : opts.download ? '?download=1' : '';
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

/** Read width/height/duration of a local video file before upload. */
export function videoMeta(file: File): Promise<{ width?: number; height?: number; duration?: number }> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    const done = (r: { width?: number; height?: number; duration?: number }) => {
      URL.revokeObjectURL(url);
      resolve(r);
    };
    v.preload = 'metadata';
    v.onloadedmetadata = () => done({ width: v.videoWidth, height: v.videoHeight, duration: v.duration });
    v.onerror = () => done({});
    setTimeout(() => done({}), 4000);
    v.src = url;
  });
}
