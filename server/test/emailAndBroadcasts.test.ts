import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PushNotificationPayload } from '@timba/shared';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { db } from '../src/db.js';
import { type OutgoingMail, setMailSenderForTest } from '../src/mailer.js';
import { setPushSenderForTest } from '../src/push.js';
import { sendDueCampaigns } from '../src/services/campaigns.js';

let app: FastifyInstance;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-email-test-'));

const sentMails: OutgoingMail[] = [];
const sentPushes: { endpoint: string; payload: PushNotificationPayload }[] = [];

function extractCode(mail: OutgoingMail): string {
  const m = mail.subject.match(/\b(\d{6})\b/) ?? mail.text.match(/\b(\d{6})\b/);
  if (!m) throw new Error(`No 6-digit code in mail: ${mail.subject}`);
  return m[1]!;
}

beforeAll(async () => {
  config.dataDir = tmp;
  config.adminPassword = 'adminpass';
  config.publicUrl = 'https://timgram.ru';
  config.smtpHost = 'smtp.timeweb.ru';
  config.smtpPort = 465;
  config.smtpSecure = true;
  config.smtpUser = 'noreply@timgram.ru';
  config.smtpPass = 'secret-smtp-pass';

  setMailSenderForTest(async (mail) => {
    sentMails.push(mail);
  });
  setPushSenderForTest(async (endpoint, payload) => {
    sentPushes.push({ endpoint, payload });
  });

  app = await buildApp({ dbFile: ':memory:' });
});

beforeEach(() => {
  sentMails.length = 0;
  sentPushes.length = 0;
});

afterAll(async () => {
  setMailSenderForTest(null);
  setPushSenderForTest(null);
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

let ipCounter = 1;
const nextIp = () => `10.42.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

async function makeClient(cookie: string, id: number) {
  return {
    id,
    cookie,
    req: async (method: string, url: string, body?: unknown) => {
      const r = await app.inject({
        method: method as 'GET',
        url,
        payload: body as object,
        headers: { cookie },
        remoteAddress: nextIp(),
      });
      return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null, headers: r.headers };
    },
  };
}

async function adminClient() {
  const r = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'admin', password: 'adminpass' },
    remoteAddress: nextIp(),
  });
  expect(r.statusCode).toBe(200);
  const cookie = String(r.headers['set-cookie']).split(';')[0]!;
  return makeClient(cookie, JSON.parse(r.body).id);
}

describe('Email verification, login by email, password recovery & privacy', () => {
  it('enforces mandatory email verification on registration and sends branded HTML email with logo and site link', async () => {
    const statusRes = await app.inject({ method: 'GET', url: '/api/app/status' });
    expect(JSON.parse(statusRes.body).emailEnabled).toBe(true);

    // Direct registration without email code must be rejected when SMTP is active
    const noCode = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      remoteAddress: nextIp(),
      payload: { username: 'kirill', password: 'password123', firstName: 'Кирилл' },
    });
    expect(noCode.statusCode).toBe(400);
    expect(JSON.parse(noCode.body).error).toBe('email_verification_required');

    // Step 1: Request verification code
    const sendRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register/send-code',
      remoteAddress: nextIp(),
      payload: {
        username: 'kirill',
        email: 'Kirill@TimGram.ru',
        password: 'password123',
        firstName: 'Кирилл',
      },
    });
    expect(sendRes.statusCode).toBe(200);
    expect(sentMails).toHaveLength(1);
    const mail = sentMails[0]!;
    expect(mail.to).toBe('kirill@timgram.ru');
    expect(mail.html).toContain('https://timgram.ru/api/icon/192');
    expect(mail.html).toContain('https://timgram.ru');
    expect(mail.html).toContain('Кирилл');

    // Immediate resend within 60s cooldown is rejected with retryAfterSec
    const cooldownRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register/send-code',
      remoteAddress: nextIp(),
      payload: {
        username: 'kirill',
        email: 'kirill@timgram.ru',
        password: 'password123',
        firstName: 'Кирилл',
      },
    });
    expect(cooldownRes.statusCode).toBe(429);
    expect(JSON.parse(cooldownRes.body).retryAfterSec).toBeGreaterThan(0);

    const code = extractCode(mail);
    const wrongCode = code === '000000' ? '111111' : '000000';

    // Wrong code is rejected
    const badReg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      remoteAddress: nextIp(),
      payload: {
        username: 'kirill',
        email: 'kirill@timgram.ru',
        code: wrongCode,
        password: 'password123',
        firstName: 'Кирилл',
      },
    });
    expect(badReg.statusCode).toBe(400);

    // Correct code registers & logs in
    const okReg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      remoteAddress: nextIp(),
      payload: {
        username: 'kirill',
        email: 'Kirill@TimGram.ru',
        code,
        password: 'password123',
        firstName: 'Кирилл',
      },
    });
    expect(okReg.statusCode).toBe(200);
    const me = JSON.parse(okReg.body);
    expect(me.username).toBe('kirill');
    expect(me.email).toBe('kirill@timgram.ru');

    // Duplicate email on another account is rejected (case-insensitively)
    const dupSend = await app.inject({
      method: 'POST',
      url: '/api/auth/register/send-code',
      remoteAddress: nextIp(),
      payload: {
        username: 'kirill2',
        email: 'KIRILL@TIMGRAM.RU',
        password: 'password123',
      },
    });
    expect(dupSend.statusCode).toBe(409);
    expect(JSON.parse(dupSend.body).error).toBe('email_taken');
  });

  it('supports login by both @username and email (case-insensitive)', async () => {
    const byUsername = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: nextIp(),
      payload: { username: '@kirill', password: 'password123' },
    });
    expect(byUsername.statusCode).toBe(200);

    const byEmail = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: nextIp(),
      payload: { username: 'KIRILL@TIMGRAM.RU', password: 'password123' },
    });
    expect(byEmail.statusCode).toBe(200);
    expect(JSON.parse(byEmail.body).username).toBe('kirill');
  });

  it('binds email on legacy accounts and enforces email privacy (nobody / contacts / everybody)', async () => {
    // Insert a legacy user without email (simulating pre-migration account)
    const admin = await adminClient();
    await app.inject({
      method: 'POST',
      url: '/api/auth/register/send-code',
      remoteAddress: nextIp(),
      payload: { username: 'masha', email: 'masha@timgram.ru', password: 'password123', firstName: 'Маша' },
    });
    const mashaCode = extractCode(sentMails.at(-1)!);
    const mashaReg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      remoteAddress: nextIp(),
      payload: { username: 'masha', email: 'masha@timgram.ru', code: mashaCode, password: 'password123', firstName: 'Маша' },
    });
    const masha = await makeClient(String(mashaReg.headers['set-cookie']).split(';')[0]!, JSON.parse(mashaReg.body).id);

    // Admin clears masha's email -> masha binds a new email via code
    expect((await admin.req('POST', `/api/admin/users/${masha.id}/email`, { email: '' })).status).toBe(200);
    expect((await masha.req('GET', '/api/auth/me')).body.email).toBeNull();

    sentMails.length = 0;
    const bindSend = await masha.req('POST', '/api/me/email/send-code', { email: 'masha.new@timgram.ru' });
    expect(bindSend.status).toBe(200);
    const bindCode = extractCode(sentMails[0]!);
    const bindConfirm = await masha.req('POST', '/api/me/email/confirm', { email: 'masha.new@timgram.ru', code: bindCode });
    expect(bindConfirm.status).toBe(200);
    expect(bindConfirm.body.email).toBe('masha.new@timgram.ru');

    // Login as kirill to check privacy visibility
    const kirillLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: nextIp(),
      payload: { username: 'kirill', password: 'password123' },
    });
    const kirill = await makeClient(String(kirillLogin.headers['set-cookie']).split(';')[0]!, JSON.parse(kirillLogin.body).id);

    // Default privacy is 'nobody': kirill cannot see masha's email, but admin can
    expect((await kirill.req('GET', `/api/users/${masha.id}`)).body.email).toBeNull();
    expect((await admin.req('GET', `/api/users/${masha.id}`)).body.email).toBe('masha.new@timgram.ru');

    // Privacy 'contacts': only users in masha's contacts see her email
    await masha.req('PUT', '/api/me/privacy', { email: 'contacts' });
    expect((await kirill.req('GET', `/api/users/${masha.id}`)).body.email).toBeNull();
    await masha.req('POST', '/api/contacts', { userId: kirill.id });
    expect((await kirill.req('GET', `/api/users/${masha.id}`)).body.email).toBe('masha.new@timgram.ru');

    // Privacy 'everybody': profile-preview also shows it
    await masha.req('PUT', '/api/me/privacy', { email: 'everybody' });
    expect((await masha.req('GET', '/api/me/profile-preview')).body.email).toBe('masha.new@timgram.ru');
  });

  it('requires email code when a user changes their own password, while admin sets password directly without code', async () => {
    const kirillLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: nextIp(),
      payload: { username: 'kirill', password: 'password123' },
    });
    const kirill = await makeClient(String(kirillLogin.headers['set-cookie']).split(';')[0]!, JSON.parse(kirillLogin.body).id);

    // User cannot change password without email code
    const directTry = await kirill.req('POST', '/api/me/password', {
      oldPassword: 'password123',
      newPassword: 'newpassword456',
    });
    expect(directTry.status).toBe(400);
    expect(directTry.body.error).toBe('email_verification_required');

    // User requests code and confirms
    sentMails.length = 0;
    const sendPwCode = await kirill.req('POST', '/api/me/password/send-code', {
      oldPassword: 'password123',
      newPassword: 'newpassword456',
    });
    expect(sendPwCode.status).toBe(200);
    expect(sendPwCode.body.maskedEmail).toContain('@timgram.ru');
    const pwCode = extractCode(sentMails[0]!);

    const changeOk = await kirill.req('POST', '/api/me/password', {
      oldPassword: 'password123',
      newPassword: 'newpassword456',
      code: pwCode,
    });
    expect(changeOk.status).toBe(200);

    // Admin still overrides user's password directly WITHOUT any email code
    const admin = await adminClient();
    const adminOverride = await admin.req('POST', `/api/admin/users/${kirill.id}/password`, {
      password: 'adminset789',
    });
    expect(adminOverride.status).toBe(200);

    const relogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: nextIp(),
      payload: { username: 'kirill@timgram.ru', password: 'adminset789' },
    });
    expect(relogin.statusCode).toBe(200);
  });

  it('resets forgotten password via email code, revokes old sessions, and signs in automatically', async () => {
    // Open an existing session for kirill that must get revoked upon reset
    const oldLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: nextIp(),
      payload: { username: 'kirill', password: 'adminset789' },
    });
    const oldClient = await makeClient(String(oldLogin.headers['set-cookie']).split(';')[0]!, JSON.parse(oldLogin.body).id);
    expect((await oldClient.req('GET', '/api/auth/me')).status).toBe(200);

    // Step 1: Request reset by @username
    sentMails.length = 0;
    const reqReset = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/send-code',
      remoteAddress: nextIp(),
      payload: { identifier: '@kirill' },
    });
    expect(reqReset.statusCode).toBe(200);
    expect(JSON.parse(reqReset.body).maskedEmail).toBe('ki***l@timgram.ru');
    const resetCode = extractCode(sentMails[0]!);

    // Step 2: Verify code (non-consuming)
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/verify',
      remoteAddress: nextIp(),
      payload: { identifier: 'kirill', code: resetCode },
    });
    expect(verifyRes.statusCode).toBe(200);

    // Step 3: Confirm new password -> revokes old session & sets fresh session cookie
    const confirmRes = await app.inject({
      method: 'POST',
      url: '/api/auth/password-reset/confirm',
      remoteAddress: nextIp(),
      payload: { identifier: 'kirill@timgram.ru', code: resetCode, newPassword: 'recovered999' },
    });
    expect(confirmRes.statusCode).toBe(200);
    const newCookie = String(confirmRes.headers['set-cookie']).split(';')[0]!;
    expect(newCookie).toContain('=');

    // Old session is revoked!
    expect((await oldClient.req('GET', '/api/auth/me')).status).toBe(401);

    // New session works!
    const newClient = await makeClient(newCookie, JSON.parse(confirmRes.body).id);
    expect((await newClient.req('GET', '/api/auth/me')).status).toBe(200);
  });
});

describe('Admin Notification Center (Push & Email broadcasts, templates, scheduling)', () => {
  it('estimates audience, saves templates, sends personalized Push + Email broadcasts and runs scheduled campaigns', async () => {
    const admin = await adminClient();
    await admin.req('POST', `/api/admin/users/${admin.id}/email`, { email: 'admin@timgram.ru' });

    // Subscribe kirill to Web Push so we verify Push delivery too
    const kirillLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress: nextIp(),
      payload: { username: 'kirill', password: 'recovered999' },
    });
    const kirill = await makeClient(String(kirillLogin.headers['set-cookie']).split(';')[0]!, JSON.parse(kirillLogin.body).id);
    const subRes = await kirill.req('POST', '/api/push/subscribe', {
      endpoint: 'https://push.example.test/sub/kirill-1',
      keys: { p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFg', auth: 'UUxI4O8-FbRouAevSmBQ6o' },
    });
    expect(subRes.status).toBe(200);

    // Check overview
    const ov = await admin.req('GET', '/api/admin/notification-center');
    expect(ov.status).toBe(200);
    expect(ov.body.smtpConfigured).toBe(true);
    expect(ov.body.usersWithEmail).toBeGreaterThanOrEqual(3);
    expect(ov.body.pushSubscriptions).toBe(1);

    // Estimate selected audience
    const est = await admin.req('POST', '/api/admin/notification-center/estimate', {
      mode: 'selected',
      userIds: [kirill.id],
    });
    expect(est.status).toBe(200);
    expect(est.body).toEqual({ totalUsers: 1, pushUsers: 1, pushSubscriptions: 1, emailUsers: 1 });

    // Test SMTP email
    sentMails.length = 0;
    const testMailRes = await admin.req('POST', '/api/admin/notification-center/test-email', { to: 'check@timgram.ru' });
    expect(testMailRes.status).toBe(200);
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0]!.to).toBe('check@timgram.ru');

    // Create & delete template
    const tpl = await admin.req('POST', '/api/admin/notification-center/templates', {
      name: 'Анонс релиза',
      channels: ['push', 'email'],
      pushTitle: 'Релиз!',
      pushBody: 'Привет, {name}!',
      emailSubject: 'Релиз TimbaGram',
      emailBody: 'Обновление готово.',
    });
    expect(tpl.status).toBe(200);
    expect(tpl.body.name).toBe('Анонс релиза');

    // Immediate Push + Email campaign to selected user with {name} & {username} personalization
    sentMails.length = 0;
    sentPushes.length = 0;
    const campaign = await admin.req('POST', '/api/admin/notification-center/campaigns', {
      title: 'Весенний анонс',
      channels: ['push', 'email'],
      audience: { mode: 'selected', userIds: [kirill.id] },
      pushTitle: 'Привет, {name}',
      pushBody: 'Новости для {username}',
      pushUrl: '/premium',
      emailSubject: 'Письмо для {name}',
      emailHeading: 'Здравствуйте, {name}!',
      emailBody: 'Ваш ник: {username}.\n\nПриятного общения!',
      emailCtaLabel: 'Открыть Премиум',
      emailCtaUrl: '/premium',
      action: 'send_now',
    });
    expect(campaign.status).toBe(200);
    expect(campaign.body.status).toBe('sent');
    expect(campaign.body.stats.pushSent).toBe(1);
    expect(campaign.body.stats.emailSent).toBe(1);

    expect(sentPushes).toHaveLength(1);
    expect(sentPushes[0]!.payload.title).toBe('Привет, Кирилл');
    expect(sentPushes[0]!.payload.body).toBe('Новости для @kirill');
    expect(sentPushes[0]!.payload.alwaysShow).toBe(true);

    expect(sentMails).toHaveLength(1);
    expect(sentMails[0]!.to).toBe('kirill@timgram.ru');
    expect(sentMails[0]!.subject).toBe('Письмо для Кирилл');
    expect(sentMails[0]!.html).toContain('Здравствуйте, Кирилл!');
    expect(sentMails[0]!.html).toContain('https://timgram.ru/premium');
    expect(sentMails[0]!.html).toContain('https://timgram.ru/api/icon/192');

    // Scheduled campaign -> move scheduled_at into the past -> run sendDueCampaigns()
    sentMails.length = 0;
    const sched = await admin.req('POST', '/api/admin/notification-center/campaigns', {
      title: 'Отложенный дайджест',
      channels: ['email'],
      audience: { mode: 'selected', userIds: [kirill.id] },
      emailSubject: 'Отложенное письмо',
      emailBody: 'Пришло точно по расписанию!',
      action: 'schedule',
      scheduledAt: Date.now() + 120_000,
    });
    expect(sched.status).toBe(200);
    expect(sched.body.status).toBe('scheduled');

    db.prepare('UPDATE admin_campaigns SET scheduled_at = ? WHERE id = ?').run(Date.now() - 1000, sched.body.id);
    const processed = await sendDueCampaigns();
    expect(processed).toBe(1);
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0]!.subject).toBe('Отложенное письмо');

    expect((await admin.req('DELETE', `/api/admin/notification-center/templates/${tpl.body.id}`)).status).toBe(200);
  });
});
