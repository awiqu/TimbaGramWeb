import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ALL_ADMIN_PERMISSIONS,
  DEFAULT_NEW_ADMIN_PERMISSIONS,
  NO_ADMIN_PERMISSIONS,
  type AdminPermissions,
} from '@timba/shared';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { type OutgoingMail, setMailSenderForTest } from '../src/mailer.js';

let app: FastifyInstance;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-admin-roles-test-'));
const sentMails: OutgoingMail[] = [];

function extractCode(mail: OutgoingMail): string {
  const m = mail.subject.match(/\b(\d{6})\b/) ?? mail.text.match(/\b(\d{6})\b/);
  if (!m) throw new Error(`No 6-digit code in mail: ${mail.subject}`);
  return m[1]!;
}

let ipCounter = 1;
const nextIp = () => `10.88.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

function parseCookieHeader(setCookie: string | string[] | undefined, name = 'tg_session'): string {
  const arr = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const raw of arr) {
    const first = raw.split(';')[0]!;
    if (first.startsWith(`${name}=`)) return first;
  }
  throw new Error(`Cookie ${name} not found in ${JSON.stringify(setCookie)}`);
}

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

async function loginAs(username: string, password: string) {
  const r = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password },
    remoteAddress: nextIp(),
  });
  expect(r.statusCode).toBe(200);
  const cookie = parseCookieHeader(r.headers['set-cookie']);
  return makeClient(cookie, JSON.parse(r.body).id);
}

async function registerVerifiedUser(username: string, email: string, password = 'password123', firstName = username) {
  const s = await app.inject({
    method: 'POST',
    url: '/api/auth/register/send-code',
    remoteAddress: nextIp(),
    payload: { username, email, password, firstName },
  });
  expect(s.statusCode).toBe(200);
  const code = extractCode(sentMails[sentMails.length - 1]!);
  const r = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    remoteAddress: nextIp(),
    payload: { username, email, code, password, firstName },
  });
  expect(r.statusCode).toBe(200);
  const cookie = parseCookieHeader(r.headers['set-cookie']);
  return makeClient(cookie, JSON.parse(r.body).id);
}

beforeAll(async () => {
  config.dataDir = tmp;
  config.adminPassword = 'adminpass';
  config.publicUrl = 'https://timgram.ru';
  config.smtpHost = 'smtp.timeweb.ru';
  config.smtpPort = 465;
  config.smtpSecure = true;
  config.smtpUser = 'mail@timgram.ru';
  config.smtpPass = 'secret-smtp-pass';

  setMailSenderForTest(async (mail) => {
    sentMails.push(mail);
  });

  app = await buildApp({ dbFile: ':memory:' });
});

beforeEach(() => {
  sentMails.length = 0;
});

afterAll(async () => {
  setMailSenderForTest(null);
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('Multi-admin granular permissions, stealth, anti-escalation & ownership transfer', () => {
  it('enforces granular toggles (sensitive permissions off by default) and keeps admins completely invisible to regular users', async () => {
    const owner = await loginAs('admin', 'adminpass');
    const alice = await registerVerifiedUser('alice_mod', 'alice@timgram.ru', 'pass1234', 'Алиса');
    const bob = await registerVerifiedUser('bob_bank', 'bob@timgram.ru', 'pass1234', 'Боб');
    const regular = await registerVerifiedUser('ivan_user', 'ivan@timgram.ru', 'pass1234', 'Иван');
    const peer = await registerVerifiedUser('olga_user', 'olga@timgram.ru', 'pass1234', 'Ольга');

    // Set private phone & email ('nobody') on regular user
    await regular.req('PATCH', '/api/me', { phone: '+79991112233' });
    await regular.req('PUT', '/api/me/privacy', {
      lastSeen: 'everybody',
      calls: 'everybody',
      groupInvites: 'everybody',
      phone: 'nobody',
      email: 'nobody',
    });

    // Create a private chat between regular and peer, plus a private group owned by regular
    const dmRes = await regular.req('POST', '/api/chats/private', { userId: peer.id });
    expect(dmRes.status).toBe(200);
    await regular.req('POST', `/api/chats/${dmRes.body.id}/messages`, { text: 'Секретное сообщение' });

    const privGroupRes = await regular.req('POST', '/api/chats/group', {
      title: 'Закрытая группа Ивана',
      memberIds: [peer.id],
    });
    expect(privGroupRes.status).toBe(200);
    const privGroupId = privGroupRes.body.id as number;

    // Appoint Alice with DEFAULT_NEW_ADMIN_PERMISSIONS (stats, users, groups, badges, support — NO chats/impersonate/supergroup/bank/manageAdmins)
    const addAlice = await owner.req('POST', '/api/admin/admins', {
      userId: alice.id,
      title: 'Старший модератор',
      permissions: DEFAULT_NEW_ADMIN_PERMISSIONS,
    });
    expect(addAlice.status).toBe(200);
    expect(addAlice.body.permissions.chats).toBe(false);
    expect(addAlice.body.permissions.impersonate).toBe(false);
    expect(addAlice.body.permissions.supergroup).toBe(false);
    expect(addAlice.body.permissions.manageAdmins).toBe(false);

    // Appoint Bob with bank-only permission
    const bankOnlyPerms: AdminPermissions = { ...NO_ADMIN_PERMISSIONS, bank: true };
    const addBob = await owner.req('POST', '/api/admin/admins', {
      userId: bob.id,
      title: 'Финансы',
      permissions: bankOnlyPerms,
    });
    expect(addBob.status).toBe(200);

    // Verify Alice's MeDTO reflects non-super admin & exact permissions
    const aliceMe = await alice.req('GET', '/api/auth/me');
    expect(aliceMe.body.isAdmin).toBe(true);
    expect(aliceMe.body.isSuperAdmin).toBe(false);
    expect(aliceMe.body.adminPermissions).toEqual(DEFAULT_NEW_ADMIN_PERMISSIONS);

    // STEALTH CHECK 1: Regular user inspecting Alice's profile sees ZERO admin fields or internal title
    const publicProfile = await regular.req('GET', `/api/users/${alice.id}`);
    expect(publicProfile.status).toBe(200);
    expect(publicProfile.body.isAdmin).toBeUndefined();
    expect(publicProfile.body.isSuperAdmin).toBeUndefined();
    expect(publicProfile.body.adminTitle).toBeUndefined();
    expect(publicProfile.body.adminPermissions).toBeUndefined();
    expect(JSON.stringify(publicProfile.body)).not.toContain('Старший модератор');

    // STEALTH CHECK 2: Regular user searching users or listing public group members sees ZERO admin markers
    const pubGroup = await regular.req('POST', '/api/chats/group', {
      title: 'Общий чат',
      memberIds: [alice.id],
    });
    const membersRes = await regular.req('GET', `/api/chats/${pubGroup.body.id}/members`);
    expect(membersRes.status).toBe(200);
    const aliceMember = membersRes.body.find((m: { user: { id: number } }) => m.user.id === alice.id);
    expect(aliceMember.role).toBe('member');
    expect(aliceMember.customTitle).toBe('');
    expect(aliceMember.user.isAdmin).toBeUndefined();

    // STEALTH CHECK 3: Support ticket reply from Alice shows generic 'operator' author without leaking her identity
    const ticketRes = await regular.req('POST', '/api/support/tickets', {
      type: 'question',
      text: 'Помогите разобраться с приложением',
    });
    expect(ticketRes.status).toBe(200);
    const ticketId = (ticketRes.body.ticket?.id ?? ticketRes.body.id) as number;
    const replyRes = await alice.req('POST', `/api/admin/support/tickets/${ticketId}/messages`, {
      text: 'Здравствуйте! Чем могу помочь?',
    });
    expect(replyRes.status).toBe(200);
    const userTicketView = await regular.req('GET', `/api/support/tickets/${ticketId}`);
    const opMsg = userTicketView.body.messages.find((m: { author: string }) => m.author === 'operator');
    expect(opMsg).toBeTruthy();
    expect(JSON.stringify(opMsg)).not.toContain('alice_mod');

    // STEALTH CHECK 4: Appointed admin Alice CAN freely change her @username (unlike literal @admin)
    const renameRes = await alice.req('PATCH', '/api/me', { username: 'alice_renamed' });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.username).toBe('alice_renamed');
    const adminRename = await owner.req('PATCH', '/api/me', { username: 'not_admin' });
    expect(adminRename.status).toBe(403);

    // GRANULAR CHECKS: Alice CAN access stats, users, groups, badges, support
    expect((await alice.req('GET', '/api/admin/stats')).status).toBe(200);
    expect((await alice.req('GET', '/api/admin/users')).status).toBe(200);
    expect((await alice.req('GET', '/api/admin/groups')).status).toBe(200);
    expect((await alice.req('GET', '/api/admin/badges')).status).toBe(200);
    expect((await alice.req('GET', '/api/admin/support/tickets')).status).toBe(200);

    // GRANULAR CHECKS: Alice CANNOT read private chats, impersonate, manage bank, manage settings, or manage admins
    expect((await alice.req('GET', '/api/admin/chats')).status).toBe(403);
    expect((await alice.req('GET', `/api/admin/chats/${dmRes.body.id}/messages`)).status).toBe(403);
    expect((await alice.req('POST', `/api/admin/users/${regular.id}/impersonate`)).status).toBe(403);
    expect((await alice.req('GET', '/api/admin/bank')).status).toBe(403);
    expect((await alice.req('PUT', '/api/admin/settings', { appName: 'Hacked' })).status).toBe(403);
    expect((await alice.req('GET', '/api/admin/admins')).status).toBe(403);

    // GRANULAR CHECKS: Without `supergroup`, Alice CANNOT view Ivan's private group or his hidden phone/email on public profile
    expect((await alice.req('GET', `/api/chats/${privGroupId}/messages`)).status).toBe(403);
    const ivanAsSeenByAlice = await alice.req('GET', `/api/users/${regular.id}`);
    expect(ivanAsSeenByAlice.body.phone).toBeNull();
    expect(ivanAsSeenByAlice.body.email).toBeNull();

    // Grant `supergroup` to Alice -> now she CAN inspect the private group and hidden contacts; revoking removes it immediately
    expect((await owner.req('PATCH', `/api/admin/admins/${alice.id}`, { permissions: { supergroup: true } })).status).toBe(200);
    expect((await alice.req('GET', `/api/chats/${privGroupId}/messages`)).status).toBe(200);
    const ivanWithSuper = await alice.req('GET', `/api/users/${regular.id}`);
    expect(ivanWithSuper.body.phone).toBe('+79991112233');
    expect(ivanWithSuper.body.email).toBe('ivan@timgram.ru');

    expect((await owner.req('PATCH', `/api/admin/admins/${alice.id}`, { permissions: { supergroup: false } })).status).toBe(200);
    expect((await alice.req('GET', `/api/chats/${privGroupId}/messages`)).status).toBe(403);

    // Bob (bank-only) CAN manage bank & payment settings, CANNOT access users/stats/system brand/access settings
    expect((await bob.req('GET', '/api/admin/bank')).status).toBe(200);
    expect((await bob.req('PUT', '/api/admin/settings', { premiumPrice: 299 })).status).toBe(200);
    expect((await bob.req('PUT', '/api/admin/settings', { registrationOpen: false })).status).toBe(403);
    expect((await bob.req('GET', '/api/admin/stats')).status).toBe(403);
    expect((await bob.req('POST', `/api/admin/users/${regular.id}/ban`, { reason: 'test', devices: false })).status).toBe(403);
  });

  it('prevents privilege escalation, protects admins from peer moderation, and revokes impersonation sessions when stripped', async () => {
    const owner = await loginAs('admin', 'adminpass');
    const manager = await registerVerifiedUser('mgr_one', 'mgr1@timgram.ru');
    const peerMgr = await registerVerifiedUser('mgr_two', 'mgr2@timgram.ru');
    const helper = await registerVerifiedUser('helper_u', 'helper@timgram.ru');
    const targetUser = await registerVerifiedUser('normal_u', 'normal@timgram.ru');

    // Grant manager: users + manageAdmins + stats (NO bank, NO impersonate)
    await owner.req('POST', '/api/admin/admins', {
      userId: manager.id,
      permissions: { ...NO_ADMIN_PERMISSIONS, stats: true, users: true, manageAdmins: true },
    });
    // Grant peerMgr: manageAdmins + impersonate
    await owner.req('POST', '/api/admin/admins', {
      userId: peerMgr.id,
      permissions: { ...NO_ADMIN_PERMISSIONS, impersonate: true, manageAdmins: true },
    });

    // 1. Manager CANNOT grant `bank` or `impersonate` (permissions they don't hold themselves)
    const escalateAttempt = await manager.req('POST', '/api/admin/admins', {
      userId: helper.id,
      permissions: { ...NO_ADMIN_PERMISSIONS, stats: true, bank: true },
    });
    expect(escalateAttempt.status).toBe(403);

    // 2. Manager CAN grant subset of own permissions (`stats`)
    const validGrant = await manager.req('POST', '/api/admin/admins', {
      userId: helper.id,
      permissions: { ...NO_ADMIN_PERMISSIONS, stats: true },
    });
    expect(validGrant.status).toBe(200);

    // 3. Manager CANNOT edit own permissions, CANNOT edit peerMgr (who holds manageAdmins), CANNOT edit/ban owner or other admins
    expect((await manager.req('PATCH', `/api/admin/admins/${manager.id}`, { permissions: { bank: true } })).status).toBe(403);
    expect((await manager.req('DELETE', `/api/admin/admins/${peerMgr.id}`)).status).toBe(403);
    expect((await manager.req('DELETE', `/api/admin/admins/${owner.id}`)).status).toBe(403);
    expect((await manager.req('POST', `/api/admin/users/${helper.id}/ban`, { reason: 'x', devices: false })).status).toBe(403);
    expect((await manager.req('POST', `/api/admin/users/${owner.id}/password`, { password: 'newpassword123' })).status).toBe(403);
    expect((await manager.req('POST', `/api/admin/users/${owner.id}/email`, { email: 'hijack@timgram.ru' })).status).toBe(403);

    // 4. peerMgr impersonates targetUser -> when owner removes peerMgr's admin role, impersonation session is immediately revoked
    const impRes = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${targetUser.id}/impersonate`,
      headers: { cookie: peerMgr.cookie },
      remoteAddress: nextIp(),
    });
    expect(impRes.statusCode).toBe(200);
    const impCookie = parseCookieHeader(impRes.headers['set-cookie'], 'tg_session');
    const impMeBefore = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: impCookie } });
    expect(impMeBefore.statusCode).toBe(200);

    expect((await owner.req('DELETE', `/api/admin/admins/${peerMgr.id}`)).status).toBe(200);
    const impMeAfter = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: impCookie } });
    expect(impMeAfter.statusCode).toBe(401);
  });

  it('transfers primary ownership with password + email OTP verification and keeps former owner as a regular admin', async () => {
    const owner = await loginAs('admin', 'adminpass');
    const successor = await registerVerifiedUser('new_chief', 'chief@timgram.ru', 'chiefpass99', 'Кирилл');

    // Bind verified email to current owner (`admin`)
    expect((await owner.req('POST', `/api/admin/users/${owner.id}/email`, { email: 'owner@timgram.ru' })).status).toBe(200);
    sentMails.length = 0;

    // Non-owner admin CANNOT call transfer-owner endpoints
    await owner.req('POST', '/api/admin/admins', {
      userId: successor.id,
      permissions: ALL_ADMIN_PERMISSIONS,
    });
    expect(
      (await successor.req('POST', '/api/admin/admins/transfer-owner/send-code', {
        targetUserId: owner.id,
        password: 'chiefpass99',
      })).status,
    ).toBe(403);

    // Wrong password rejected before sending any email
    const badPw = await owner.req('POST', '/api/admin/admins/transfer-owner/send-code', {
      targetUserId: successor.id,
      password: 'wrong-password',
    });
    expect(badPw.status).toBe(403);
    expect(sentMails).toHaveLength(0);

    // Request OTP with valid password
    const sendCode = await owner.req('POST', '/api/admin/admins/transfer-owner/send-code', {
      targetUserId: successor.id,
      password: 'adminpass',
    });
    expect(sendCode.status).toBe(200);
    expect(sendCode.body.otpRequired).toBe(true);
    expect(sentMails).toHaveLength(1);
    const otp = extractCode(sentMails[0]!);

    // Confirm without OTP or with wrong OTP fails
    const missingOtp = await owner.req('POST', '/api/admin/admins/transfer-owner', {
      targetUserId: successor.id,
      password: 'adminpass',
    });
    expect(missingOtp.status).toBe(400);

    const wrongOtp = await owner.req('POST', '/api/admin/admins/transfer-owner', {
      targetUserId: successor.id,
      password: 'adminpass',
      code: otp === '000000' ? '111111' : '000000',
    });
    expect(wrongOtp.status).toBe(400);

    // Confirm with valid password + 6-digit OTP succeeds
    const confirm = await owner.req('POST', '/api/admin/admins/transfer-owner', {
      targetUserId: successor.id,
      password: 'adminpass',
      code: otp,
    });
    expect(confirm.status).toBe(200);

    // Verify new roles (`keep_admin`): successor is now primary super-admin, former owner remains a regular admin
    const successorMe = await successor.req('GET', '/api/auth/me');
    expect(successorMe.body.isAdmin).toBe(true);
    expect(successorMe.body.isSuperAdmin).toBe(true);

    const formerOwnerMe = await owner.req('GET', '/api/auth/me');
    expect(formerOwnerMe.body.isAdmin).toBe(true);
    expect(formerOwnerMe.body.isSuperAdmin).toBe(false);

    // New chief admin can still freely edit their @username (no @admin lock) AND can now edit/revoke the former chief admin's permissions!
    const renameChief = await successor.req('PATCH', '/api/me', { username: 'kirill_owner' });
    expect(renameChief.status).toBe(200);
    expect(renameChief.body.username).toBe('kirill_owner');

    // Former owner CANNOT touch the new chief admin, while new chief admin CAN restrict or remove former owner
    expect((await owner.req('DELETE', `/api/admin/admins/${successor.id}`)).status).toBe(403);
    const restrictFormer = await successor.req('PATCH', `/api/admin/admins/${owner.id}`, {
      permissions: { ...NO_ADMIN_PERMISSIONS, stats: true, support: true },
    });
    expect(restrictFormer.status).toBe(200);
    expect((await owner.req('GET', '/api/admin/bank')).status).toBe(403);
    expect((await owner.req('GET', '/api/admin/stats')).status).toBe(200);
  });
});
