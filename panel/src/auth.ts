import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { config } from './config.ts';
import * as store from './store.ts';

/**
 * Вход в панель: один код (по умолчанию 5638) и запомненное устройство.
 *
 * Cookie «<id>.<подпись>» — это не пароль: она даёт доступ только вместе с записью устройства
 * в state.json. HMAC считается по id, коду и секрету панели, поэтому смена PANEL_CODE сразу
 * выкидывает все устройства, а отзыв устройства в списке — конкретное.
 */

export const COOKIE = 'tg_panel';
const COOKIE_RE = /^[A-Za-z0-9_-]{16,64}\.[A-Za-z0-9_-]{16,64}$/;
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest();

export function clientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0];
  const ip = raw?.trim() || req.socket.remoteAddress || 'unknown';
  return ip.replace(/^::ffff:/, '');
}

export function cookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    try {
      out[name] = decodeURIComponent(value);
    } catch {
      // битый percent-encoding в чужой cookie — просто считаем её недействительной
      out[name] = '';
    }
  }
  return out;
}

const signature = (id: string) =>
  crypto.createHmac('sha256', store.get().secret).update(`panel:${id}:${config.code}`).digest('base64url');

export function cookieValue(deviceId: string): string {
  return `${deviceId}.${signature(deviceId)}`;
}

/** Устройство, которому уже вводили код и которое не отозвано, или null. */
export function currentDevice(req: IncomingMessage): store.PanelDevice | null {
  const raw = cookies(req)[COOKIE];
  if (!raw || !COOKIE_RE.test(raw)) return null;
  const [id, sig] = raw.split('.') as [string, string];
  const want = Buffer.from(signature(id));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  const device = store.findDevice(id);
  if (!device) return null;
  store.touchDevice(id);
  return device;
}

/** Код сравнивается за постоянное время, чтобы его нельзя было подобрать по времени ответа. */
export function verifyCode(input: string): boolean {
  return crypto.timingSafeEqual(sha256(input.trim()), sha256(config.code));
}

export function credentials(req: IncomingMessage, code: string): { device: store.PanelDevice; cookie: string } | null {
  if (!verifyCode(code)) return null;
  const ua = String(req.headers['user-agent'] ?? '');
  const device = store.addDevice({ name: describeDevice(ua), ua, ip: clientIp(req) });
  return { device, cookie: cookieValue(device.id) };
}

export function isSecure(req: IncomingMessage): boolean {
  const proto = req.headers['x-forwarded-proto'];
  const value = Array.isArray(proto) ? proto[0] : proto;
  return value?.split(',')[0]?.trim() === 'https' || Boolean((req.socket as { encrypted?: boolean }).encrypted);
}

export function setCookie(req: IncomingMessage, value: string): string {
  const parts = [
    `${COOKIE}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.round(config.cookieDays * 86400)}`,
  ];
  if (isSecure(req)) parts.push('Secure');
  return parts.join('; ');
}

export function clearCookie(req: IncomingMessage): string {
  const parts = [`${COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (isSecure(req)) parts.push('Secure');
  return parts.join('; ');
}

/** «iPhone · Safari» вместо простыни User-Agent — по такому имени устройство узнаётся в списке. */
export function describeDevice(ua: string): string {
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /YaBrowser/.test(ua)
          ? 'Яндекс'
          : /Chrome\/|CriOS\//.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : 'Браузер';
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'macOS'
            : /CrOS/.test(ua)
              ? 'Chromebook'
              : /Linux/.test(ua)
                ? 'Linux'
                : 'Устройство';
  return `${os} · ${browser}`;
}

export function blockedInfo(ip: string) {
  const info = store.attemptInfo(ip);
  if (info.blockedUntil > Date.now()) {
    return { blocked: true, retryAfterSec: Math.ceil((info.blockedUntil - Date.now()) / 1000), left: 0 };
  }
  return { blocked: false, retryAfterSec: 0, left: Math.max(0, config.maxAttempts - info.count) };
}
