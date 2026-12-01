import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { InjectOptions } from 'fastify';
import { expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createSession } from '../src/auth.js';
import { config } from '../src/config.js';
import { db, now } from '../src/db.js';
import { DEVICE_ACCESS_COOKIE } from '../src/deviceAccess.js';
import { attachSocket } from '../src/socket.js';

it('gates the site and login until the browser is approved, preserving existing devices', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-device-access-'));
  config.dataDir = tmp;
  config.publicDir = path.join(tmp, 'public');
  config.adminPassword = 'device-access-admin';
  config.deviceAccessCode = 'fixture-access-code';
  config.smtpPass = '';
  config.testData = false;
  fs.mkdirSync(path.join(config.publicDir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(config.publicDir, 'index.html'), '<!doctype html><title>TimbaGram</title>');
  fs.writeFileSync(path.join(config.publicDir, 'assets', 'app-check.js'), 'export const fixture = true;');
  const app = await buildApp({ dbFile: ':memory:' });
  const realtime = attachSocket(app.server);
  const base = await app.listen({ host: '127.0.0.1', port: 0 });

  function browser(initial?: { name: string; value: string }[]) {
    const cookies = new Map(initial?.map(({ name, value }) => [name, value]));
    const cookie = () => Array.from(cookies, ([name, value]) => `${name}=${value}`).join('; ');
    return {
      cookies,
      cookie,
      async request(url: string, method: InjectOptions['method'] = 'GET', payload?: object) {
        const result = await app.inject({ method, url, payload, headers: { cookie: cookie(), 'user-agent': 'fixture-browser' } });
        for (const { name, value } of result.cookies) {
          if (value) cookies.set(name, value);
          else cookies.delete(name);
        }
        return result;
      },
    };
  }

  try {
    const pinLink = '/secret/auth?code=fixture-access-code';
    const admin = browser();
    const outsider = browser();
    expect((await outsider.request('/')).statusCode).toBe(200);
    expect((await outsider.request(pinLink)).statusCode).toBe(404);
    expect(outsider.cookies.has(DEVICE_ACCESS_COOKIE)).toBe(false);

    const member = browser();
    const login = { username: 'known_member', password: 'fixture-password' };
    const registered = await member.request('/api/auth/register', 'POST', { ...login, firstName: 'Known' });
    expect(registered.statusCode).toBe(200);
    const id = registered.json().id as number;
    const legacySession = createSession(id, 'legacy-browser', '127.0.0.1');
    const legacy = browser([{ name: 'tg_session', value: legacySession }]);
    const publicIdOnly = browser([{ name: 'tg_device', value: member.cookies.get('tg_device')! }]);
    const memberAccess = member.cookies.get(DEVICE_ACCESS_COOKIE)!;
    expect(memberAccess).toHaveLength(43);
    expect((await member.request('/api/auth/logout', 'POST')).statusCode).toBe(200);
    expect((await admin.request('/api/auth/login', 'POST', { username: 'admin', password: config.adminPassword })).statusCode).toBe(200);
    admin.cookies.delete(DEVICE_ACCESS_COOKIE);
    expect((await admin.request('/api/admin/settings', 'PUT', { registrationOpen: false })).statusCode).toBe(200);
    expect(admin.cookies.has(DEVICE_ACCESS_COOKIE)).toBe(true);
    expect((await admin.request('/')).statusCode).toBe(200);

    const denied = await outsider.request('/chat/1');
    expect(denied.statusCode).toBe(403);
    expect(denied.body).toBe('403 Forbidden');
    expect(denied.headers['content-type']).toContain('text/plain');
    expect(denied.headers['cache-control']).toBe('no-store');
    expect(denied.cookies).toContainEqual(expect.objectContaining({ name: DEVICE_ACCESS_COOKIE, httpOnly: true }));
    expect((await outsider.request('/assets/app-check.js')).statusCode).toBe(403);
    expect((await outsider.request('/api/auth/login', 'POST', login)).statusCode).toBe(403);
    expect((await outsider.request('/api/app/status')).statusCode).toBe(403);
    expect((await outsider.request('/api/health')).statusCode).toBe(200);
    expect((await outsider.request('/botunknown/getMe')).statusCode).toBe(401);
    expect((await fetch(base + '/socket.io/?EIO=4&transport=polling', { headers: { cookie: outsider.cookie() } })).status).toBe(403);
    const pending = (await admin.request('/api/admin/device-access')).json().filter((d: { approvedAt: number | null }) => d.approvedAt === null);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ userAgent: 'fixture-browser' });

    expect((await member.request('/')).statusCode).toBe(200);
    expect((await member.request('/api/admin/device-access')).statusCode).toBe(401);
    expect((await member.request('/api/auth/login', 'POST', login)).statusCode).toBe(200);
    expect((await member.request(`/api/admin/device-access/${pending[0].id}/approve`, 'POST')).statusCode).toBe(403);
    expect((await admin.request(`/api/admin/device-access/${pending[0].id}/approve`, 'POST')).statusCode).toBe(200);
    expect((await outsider.request('/chat/1')).body).toContain('<title>TimbaGram</title>');
    expect((await outsider.request('/api/auth/login', 'POST', login)).statusCode).toBe(200);
    expect((await outsider.request('/api/auth/register', 'POST', { ...login, username: 'new_member' })).json().error).toBe('registration_closed');

    expect((await legacy.request('/')).statusCode).toBe(200);
    expect(legacy.cookies.has(DEVICE_ACCESS_COOKIE)).toBe(true);
    expect((await legacy.request('/api/auth/logout', 'POST')).statusCode).toBe(200);
    expect((await legacy.request('/')).statusCode).toBe(200);
    expect((await publicIdOnly.request('/')).statusCode).toBe(403);
    expect(db.prepare('SELECT token_hash FROM device_access WHERE token_hash = ?').get(memberAccess)).toBeUndefined();
    const lateSession = createSession(id, 'another-browser', '127.0.0.1');
    db.prepare('UPDATE sessions SET created_at = ? WHERE user_id = ? AND user_agent = ?').run(now() + 1000, id, 'another-browser');
    expect((await browser([{ name: 'tg_session', value: lateSession }]).request('/')).statusCode).toBe(403);

    const secretBrowser = browser();
    expect((await secretBrowser.request('/secret/auth?code=wrong')).statusCode).toBe(403);
    expect(secretBrowser.cookies.has(DEVICE_ACCESS_COOKIE)).toBe(false);
    const admitted = await secretBrowser.request(pinLink);
    expect(admitted.statusCode).toBe(302);
    expect(admitted.headers.location).toBe('/');
    expect(admitted.headers['referrer-policy']).toBe('no-referrer');
    expect((await secretBrowser.request('/')).statusCode).toBe(200);
    expect((await secretBrowser.request('/api/auth/me')).statusCode).toBe(401);

    expect((await admin.request('/api/admin/settings', 'PUT', { registrationOpen: true })).statusCode).toBe(200);
    expect((await browser().request('/')).statusCode).toBe(200);
  } finally {
    await realtime.close();
    await app.close();
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
