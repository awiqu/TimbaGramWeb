import type {
  AdminCampaignDTO,
  AdminCampaignTemplateDTO,
  AdminNotificationCenterOverview,
  AudienceEstimateDTO,
  CampaignAudience,
  CampaignChannel,
  CampaignStats,
  CampaignStatus,
} from '@timba/shared';
import { config } from '../config.js';
import { db, now } from '../db.js';
import { HttpError, badRequest, notFound } from '../errors.js';
import { isEmailActive, renderCampaignEmail, sendMail, smtpFromAddress, verifySmtpConnection } from '../mailer.js';
import { sendPushToUserWithStats } from '../push.js';
import type { UserRow } from '../serialize.js';
import { getSettings } from '../settings.js';

const DAY = 86400_000;

interface CampaignRow {
  id: number;
  title: string;
  channels: string;
  audience: string;
  push_title: string;
  push_body: string;
  push_url: string;
  push_silent: number;
  email_subject: string;
  email_heading: string;
  email_body: string;
  email_cta_label: string;
  email_cta_url: string;
  status: CampaignStatus;
  scheduled_at: number | null;
  sent_at: number | null;
  stats: string;
  created_by: number | null;
  created_at: number;
  updated_at: number;
}

interface TemplateRow {
  id: number;
  name: string;
  channels: string;
  push_title: string;
  push_body: string;
  push_url: string;
  push_silent: number;
  email_subject: string;
  email_heading: string;
  email_body: string;
  email_cta_label: string;
  email_cta_url: string;
  created_at: number;
  updated_at: number;
}

function toCampaignDTO(r: CampaignRow): AdminCampaignDTO {
  return {
    id: r.id,
    title: r.title,
    channels: JSON.parse(r.channels || '[]') as CampaignChannel[],
    audience: JSON.parse(r.audience || '{"mode":"all"}') as CampaignAudience,
    pushTitle: r.push_title,
    pushBody: r.push_body,
    pushUrl: r.push_url,
    pushSilent: !!r.push_silent,
    emailSubject: r.email_subject,
    emailHeading: r.email_heading,
    emailBody: r.email_body,
    emailCtaLabel: r.email_cta_label,
    emailCtaUrl: r.email_cta_url,
    status: r.status,
    scheduledAt: r.scheduled_at,
    sentAt: r.sent_at,
    stats: JSON.parse(r.stats || '{}') as CampaignStats,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function toTemplateDTO(r: TemplateRow): AdminCampaignTemplateDTO {
  return {
    id: r.id,
    name: r.name,
    channels: JSON.parse(r.channels || '[]') as CampaignChannel[],
    pushTitle: r.push_title,
    pushBody: r.push_body,
    pushUrl: r.push_url,
    pushSilent: !!r.push_silent,
    emailSubject: r.email_subject,
    emailHeading: r.email_heading,
    emailBody: r.email_body,
    emailCtaLabel: r.email_cta_label,
    emailCtaUrl: r.email_cta_url,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function resolveAudienceUsers(audience: CampaignAudience): UserRow[] {
  const t = now();
  const base = 'is_banned = 0 AND bot IS NULL AND is_bot = 0';
  switch (audience.mode) {
    case 'all':
      return db.prepare(`SELECT * FROM users WHERE ${base} ORDER BY id`).all() as UserRow[];
    case 'premium':
      return db
        .prepare(`SELECT * FROM users WHERE ${base} AND premium_until IS NOT NULL AND premium_until > ? ORDER BY id`)
        .all(t) as UserRow[];
    case 'non_premium':
      return db
        .prepare(`SELECT * FROM users WHERE ${base} AND (premium_until IS NULL OR premium_until <= ?) ORDER BY id`)
        .all(t) as UserRow[];
    case 'active_7d':
      return db
        .prepare(`SELECT * FROM users WHERE ${base} AND COALESCE(last_seen_at, created_at) >= ? ORDER BY id`)
        .all(t - 7 * DAY) as UserRow[];
    case 'inactive_7d':
      return db
        .prepare(`SELECT * FROM users WHERE ${base} AND COALESCE(last_seen_at, created_at) < ? ORDER BY id`)
        .all(t - 7 * DAY) as UserRow[];
    case 'selected': {
      const ids = [...new Set(audience.userIds ?? [])].filter((id) => Number.isInteger(id) && id > 0);
      if (!ids.length) return [];
      return db
        .prepare(`SELECT * FROM users WHERE ${base} AND id IN (${ids.map(() => '?').join(',')}) ORDER BY id`)
        .all(...ids) as UserRow[];
    }
  }
}

export function estimateAudience(audience: CampaignAudience): AudienceEstimateDTO {
  const users = resolveAudienceUsers(audience);
  if (!users.length) {
    return { totalUsers: 0, pushUsers: 0, pushSubscriptions: 0, emailUsers: 0 };
  }
  const ids = users.map((u) => u.id);
  const subStats = db
    .prepare(
      `SELECT COUNT(*) AS subs, COUNT(DISTINCT user_id) AS users
       FROM push_subscriptions WHERE user_id IN (${ids.map(() => '?').join(',')})`,
    )
    .get(...ids) as { subs: number; users: number };
  const emailUsers = users.filter((u) => Boolean(u.email?.trim())).length;
  return {
    totalUsers: users.length,
    pushUsers: subStats.users,
    pushSubscriptions: subStats.subs,
    emailUsers,
  };
}

export function getNotificationCenterOverview(): AdminNotificationCenterOverview {
  const s = getSettings();
  const totalUsers = (
    db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_banned = 0 AND bot IS NULL AND is_bot = 0').get() as { c: number }
  ).c;
  const usersWithEmail = (
    db
      .prepare("SELECT COUNT(*) AS c FROM users WHERE is_banned = 0 AND bot IS NULL AND is_bot = 0 AND email IS NOT NULL AND email != ''")
      .get() as { c: number }
  ).c;
  const pushRow = db
    .prepare(
      `SELECT COUNT(*) AS subs, COUNT(DISTINCT p.user_id) AS users
       FROM push_subscriptions p
       JOIN users u ON u.id = p.user_id
       WHERE u.is_banned = 0 AND u.bot IS NULL AND u.is_bot = 0`,
    )
    .get() as { subs: number; users: number };

  const campaigns = (
    db.prepare('SELECT * FROM admin_campaigns ORDER BY id DESC LIMIT 50').all() as CampaignRow[]
  ).map(toCampaignDTO);
  const templates = (
    db.prepare('SELECT * FROM admin_campaign_templates ORDER BY id DESC LIMIT 50').all() as TemplateRow[]
  ).map(toTemplateDTO);

  return {
    smtpConfigured: isEmailActive(),
    smtpHost: config.smtpHost,
    smtpPort: config.smtpPort,
    smtpSecure: config.smtpSecure,
    smtpFrom: isEmailActive() ? smtpFromAddress(s.appName) : '',
    publicUrl: config.publicUrl,
    totalUsers,
    usersWithEmail,
    usersWithoutEmail: Math.max(0, totalUsers - usersWithEmail),
    pushUsers: pushRow.users,
    pushSubscriptions: pushRow.subs,
    campaigns,
    templates,
  };
}

function personalize(text: string, u: Pick<UserRow, 'first_name' | 'last_name' | 'username'>): string {
  const name = u.first_name.trim() || `@${u.username}`;
  const fullName = `${u.first_name} ${u.last_name}`.trim() || `@${u.username}`;
  return text
    .replace(/\{name\}/gi, name)
    .replace(/\{fullname\}/gi, fullName)
    .replace(/\{username\}/gi, `@${u.username}`);
}

export interface SaveCampaignInput {
  title: string;
  channels: CampaignChannel[];
  audience: CampaignAudience;
  pushTitle: string;
  pushBody: string;
  pushUrl: string;
  pushSilent: boolean;
  emailSubject: string;
  emailHeading: string;
  emailBody: string;
  emailCtaLabel: string;
  emailCtaUrl: string;
  action: 'draft' | 'schedule' | 'send_now';
  scheduledAt: number | null;
}

function requireCampaign(id: number): CampaignRow {
  const row = db.prepare('SELECT * FROM admin_campaigns WHERE id = ?').get(id) as CampaignRow | undefined;
  if (!row) throw notFound('Рассылка не найдена');
  return row;
}

export async function createOrUpdateCampaign(
  input: SaveCampaignInput,
  actorId: number,
  opts: { id?: number; siteOrigin?: string | null } = {},
): Promise<AdminCampaignDTO> {
  if (input.action === 'send_now' || input.action === 'schedule') {
    if (input.channels.includes('email') && !isEmailActive()) {
      throw new HttpError(503, 'smtp_not_configured', 'Для Email-рассылки сначала настройте SMTP в .env');
    }
  }
  const t = now();
  if (input.action === 'schedule') {
    if (!input.scheduledAt || input.scheduledAt <= t + 10_000) {
      throw badRequest('Время запланированной отправки должно быть в будущем');
    }
  }

  const nextStatus: CampaignStatus = input.action === 'schedule' ? 'scheduled' : 'draft';
  const scheduledAt = input.action === 'schedule' ? input.scheduledAt : null;

  let campaignId: number;
  if (opts.id) {
    const prev = requireCampaign(opts.id);
    if (prev.status === 'sending' || prev.status === 'sent') {
      throw badRequest('Отправленную рассылку нельзя изменить — продублируйте её');
    }
    db.prepare(
      `UPDATE admin_campaigns SET
         title = ?, channels = ?, audience = ?,
         push_title = ?, push_body = ?, push_url = ?, push_silent = ?,
         email_subject = ?, email_heading = ?, email_body = ?, email_cta_label = ?, email_cta_url = ?,
         status = ?, scheduled_at = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      input.title,
      JSON.stringify(input.channels),
      JSON.stringify(input.audience),
      input.pushTitle,
      input.pushBody,
      input.pushUrl || '/',
      input.pushSilent ? 1 : 0,
      input.emailSubject,
      input.emailHeading,
      input.emailBody,
      input.emailCtaLabel,
      input.emailCtaUrl,
      nextStatus,
      scheduledAt,
      t,
      opts.id,
    );
    campaignId = opts.id;
  } else {
    const res = db
      .prepare(
        `INSERT INTO admin_campaigns (
           title, channels, audience,
           push_title, push_body, push_url, push_silent,
           email_subject, email_heading, email_body, email_cta_label, email_cta_url,
           status, scheduled_at, stats, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?)`,
      )
      .run(
        input.title,
        JSON.stringify(input.channels),
        JSON.stringify(input.audience),
        input.pushTitle,
        input.pushBody,
        input.pushUrl || '/',
        input.pushSilent ? 1 : 0,
        input.emailSubject,
        input.emailHeading,
        input.emailBody,
        input.emailCtaLabel,
        input.emailCtaUrl,
        nextStatus,
        scheduledAt,
        actorId,
        t,
        t,
      );
    campaignId = Number(res.lastInsertRowid);
  }

  if (input.action === 'send_now') {
    return executeCampaign(campaignId, opts.siteOrigin);
  }
  return toCampaignDTO(requireCampaign(campaignId));
}

export async function executeCampaign(id: number, siteOrigin?: string | null): Promise<AdminCampaignDTO> {
  const row = requireCampaign(id);
  if (row.status === 'sending' || row.status === 'sent') {
    return toCampaignDTO(row);
  }

  const channels = JSON.parse(row.channels || '[]') as CampaignChannel[];
  const audience = JSON.parse(row.audience || '{"mode":"all"}') as CampaignAudience;

  if (channels.includes('email') && !isEmailActive()) {
    const failedStats: CampaignStats = { error: 'SMTP не настроен в .env' };
    db.prepare(`UPDATE admin_campaigns SET status = 'failed', stats = ?, updated_at = ? WHERE id = ?`).run(
      JSON.stringify(failedStats),
      now(),
      id,
    );
    return toCampaignDTO(requireCampaign(id));
  }

  const claimed = db
    .prepare(`UPDATE admin_campaigns SET status = 'sending', updated_at = ? WHERE id = ? AND status IN ('draft', 'scheduled', 'failed', 'canceled')`)
    .run(now(), id);
  if (!claimed.changes) return toCampaignDTO(requireCampaign(id));

  const s = getSettings();
  const users = resolveAudienceUsers(audience);
  const stats: CampaignStats = {
    targetUsers: users.length,
    pushUsers: 0,
    pushSubscriptions: 0,
    pushSent: 0,
    pushFailed: 0,
    emailUsers: 0,
    emailSent: 0,
    emailFailed: 0,
  };

  const errors: string[] = [];

  try {
    if (channels.includes('push')) {
      const batchSize = 10;
      for (let i = 0; i < users.length; i += batchSize) {
        const chunk = users.slice(i, i + batchSize);
        const results = await Promise.all(
          chunk.map((u) =>
            sendPushToUserWithStats(u.id, {
              title: personalize(row.push_title || s.appName, u),
              body: personalize(row.push_body, u),
              chatId: 0,
              url: row.push_url || '/',
              tag: `campaign-${row.id}`,
              ...(row.push_silent ? { silent: true } : {}),
            }),
          ),
        );
        for (const res of results) {
          if (res.subscriptions > 0) stats.pushUsers = (stats.pushUsers ?? 0) + 1;
          stats.pushSubscriptions = (stats.pushSubscriptions ?? 0) + res.subscriptions;
          stats.pushSent = (stats.pushSent ?? 0) + res.sent;
          stats.pushFailed = (stats.pushFailed ?? 0) + res.failed;
        }
      }
    }

    if (channels.includes('email')) {
      const recipients = users.filter((u) => Boolean(u.email?.trim()));
      stats.emailUsers = recipients.length;
      const batchSize = 3;
      for (let i = 0; i < recipients.length; i += batchSize) {
        const chunk = recipients.slice(i, i + batchSize);
        await Promise.all(
          chunk.map(async (u) => {
            try {
              const rendered = renderCampaignEmail({
                subject: personalize(row.email_subject, u),
                heading: personalize(row.email_heading || row.email_subject, u),
                body: personalize(row.email_body, u),
                ctaLabel: row.email_cta_label ? personalize(row.email_cta_label, u) : '',
                ctaUrl: row.email_cta_url,
                siteOrigin,
              });
              await sendMail({
                to: u.email!,
                subject: rendered.subject,
                text: rendered.text,
                html: rendered.html,
              });
              stats.emailSent = (stats.emailSent ?? 0) + 1;
            } catch (err) {
              stats.emailFailed = (stats.emailFailed ?? 0) + 1;
              if (errors.length < 3) errors.push(err instanceof Error ? err.message : 'SMTP error');
            }
          }),
        );
      }
    }

    if (errors.length) stats.error = errors.join('; ');
    const allFailed =
      errors.length > 0 &&
      (stats.pushSent ?? 0) === 0 &&
      (stats.emailSent ?? 0) === 0 &&
      ((stats.emailFailed ?? 0) > 0 || (stats.pushFailed ?? 0) > 0);
    const finalStatus: CampaignStatus = allFailed ? 'failed' : 'sent';
    const finishedAt = now();
    db.prepare(
      `UPDATE admin_campaigns SET status = ?, sent_at = ?, stats = ?, updated_at = ? WHERE id = ?`,
    ).run(finalStatus, finalStatus === 'sent' ? finishedAt : null, JSON.stringify(stats), finishedAt, id);
  } catch (err) {
    stats.error = err instanceof Error ? err.message : 'Ошибка рассылки';
    db.prepare(`UPDATE admin_campaigns SET status = 'failed', stats = ?, updated_at = ? WHERE id = ?`).run(
      JSON.stringify(stats),
      now(),
      id,
    );
  }

  return toCampaignDTO(requireCampaign(id));
}

export function cancelScheduledCampaign(id: number): AdminCampaignDTO {
  const row = requireCampaign(id);
  if (row.status !== 'scheduled') throw badRequest('Отменить можно только запланированную рассылку');
  db.prepare(`UPDATE admin_campaigns SET status = 'canceled', scheduled_at = NULL, updated_at = ? WHERE id = ?`).run(now(), id);
  return toCampaignDTO(requireCampaign(id));
}

export function deleteCampaign(id: number) {
  const row = requireCampaign(id);
  if (row.status === 'sending') throw badRequest('Подождите окончания отправки');
  db.prepare('DELETE FROM admin_campaigns WHERE id = ?').run(id);
}

// ---------- Templates ----------

export function createCampaignTemplate(input: {
  name: string;
  channels: CampaignChannel[];
  pushTitle: string;
  pushBody: string;
  pushUrl: string;
  pushSilent: boolean;
  emailSubject: string;
  emailHeading: string;
  emailBody: string;
  emailCtaLabel: string;
  emailCtaUrl: string;
}): AdminCampaignTemplateDTO {
  const t = now();
  const res = db
    .prepare(
      `INSERT INTO admin_campaign_templates (
         name, channels, push_title, push_body, push_url, push_silent,
         email_subject, email_heading, email_body, email_cta_label, email_cta_url,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.name,
      JSON.stringify(input.channels),
      input.pushTitle,
      input.pushBody,
      input.pushUrl || '/',
      input.pushSilent ? 1 : 0,
      input.emailSubject,
      input.emailHeading,
      input.emailBody,
      input.emailCtaLabel,
      input.emailCtaUrl,
      t,
      t,
    );
  const id = Number(res.lastInsertRowid);
  return toTemplateDTO(db.prepare('SELECT * FROM admin_campaign_templates WHERE id = ?').get(id) as TemplateRow);
}

export function deleteCampaignTemplate(id: number) {
  const res = db.prepare('DELETE FROM admin_campaign_templates WHERE id = ?').run(id);
  if (!res.changes) throw notFound('Шаблон не найден');
}

// ---------- Test Push & Test Email ----------

export async function sendAdminTestPush(adminUser: UserRow): Promise<{ subscriptions: number; sent: number; failed: number }> {
  const s = getSettings();
  return sendPushToUserWithStats(adminUser.id, {
    title: `${s.appName} · Тест Push`,
    body: `Привет, ${adminUser.first_name || `@${adminUser.username}`}! Push-уведомления работают исправно.`,
    chatId: 0,
    url: '/',
    tag: `admin-test-push-${now()}`,
    alwaysShow: true,
  });
}

export async function sendAdminTestEmail(to: string, siteOrigin?: string | null): Promise<void> {
  await verifySmtpConnection();
  const s = getSettings();
  const rendered = renderCampaignEmail({
    subject: `Проверка почты — ${s.appName}`,
    heading: 'Почтовый сервер подключён',
    body: `Это тестовое письмо из Центра уведомлений ${s.appName}.\n\nSMTP-подключение работает исправно — письма с кодами подтверждения и рассылками готовы к отправке.`,
    ctaLabel: `Открыть ${s.appName}`,
    ctaUrl: '/',
    siteOrigin,
  });
  await sendMail({
    to,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
  });
}

// ---------- Scheduled campaigns background runner ----------

let campaignTimer: ReturnType<typeof setInterval> | null = null;
let runningDue = false;

export async function sendDueCampaigns(): Promise<number> {
  if (runningDue) return 0;
  runningDue = true;
  try {
    const due = db
      .prepare(`SELECT id FROM admin_campaigns WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ? ORDER BY scheduled_at, id LIMIT 10`)
      .all(now()) as { id: number }[];
    for (const r of due) {
      await executeCampaign(r.id);
    }
    return due.length;
  } finally {
    runningDue = false;
  }
}

export function startCampaignTimer() {
  if (campaignTimer) return;
  campaignTimer = setInterval(() => {
    void sendDueCampaigns().catch(() => {
      /* ignore during shutdown */
    });
  }, 15_000);
  campaignTimer.unref();
}

export function stopCampaignTimer() {
  if (campaignTimer) {
    clearInterval(campaignTimer);
    campaignTimer = null;
  }
}
