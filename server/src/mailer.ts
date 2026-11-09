import crypto from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';
import { config, isSmtpConfigured, setEmailTestOverride } from './config.js';
import { db, now } from './db.js';
import { HttpError, badRequest } from './errors.js';
import { getSettings } from './settings.js';

export type EmailCodePurpose = 'login_2fa' | 'manage_2fa' | 'register' | 'bind_email' | 'change_password' | 'reset_password' | 'transfer_owner';

export const EMAIL_CODE_TTL_MS = 10 * 60_000;
export const EMAIL_CODE_COOLDOWN_MS = 60_000;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;

export interface OutgoingMail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export type MailSender = (mail: OutgoingMail) => Promise<void>;

let testSender: MailSender | null = null;
let cachedTransport: { key: string; transport: Transporter } | null = null;
let cachedHmacSecret: { dbRef: unknown; secret: string } | null = null;

/** Used by automated tests to intercept outgoing emails without opening real TCP connections. */
export function setMailSenderForTest(sender: MailSender | null) {
  testSender = sender;
  setEmailTestOverride(Boolean(sender));
}

export function isEmailActive(): boolean {
  return isSmtpConfigured();
}

export function smtpFromAddress(appName?: string): string {
  if (config.smtpFrom) return config.smtpFrom;
  const name = (appName ?? getSettings().appName).replace(/["<>]/g, '').trim() || 'TimbaGram';
  return config.smtpUser ? `"${name}" <${config.smtpUser}>` : name;
}

function getTransport(): Transporter {
  const key = JSON.stringify([config.smtpHost, config.smtpPort, config.smtpSecure, config.smtpUser, config.smtpPass]);
  if (cachedTransport && cachedTransport.key === key) return cachedTransport.transport;
  const transport = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    auth: {
      user: config.smtpUser,
      pass: config.smtpPass,
    },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 25_000,
  });
  cachedTransport = { key, transport };
  return transport;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resolveSiteUrl(siteOrigin?: string | null): string {
  const candidate = (config.publicUrl || siteOrigin || 'https://timgram.ru').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
}

function formatSiteHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url.replace(/^https?:\/\//i, '');
  }
}

function renderEmailShell(opts: {
  appName: string;
  siteUrl: string;
  logoVersion: number;
  preheader: string;
  badgeText: string;
  heading: string;
  innerHtml: string;
  footerNote: string;
}): string {
  const { appName, siteUrl, logoVersion, preheader, badgeText, heading, innerHtml, footerNote } = opts;
  const safeApp = escapeHtml(appName);
  const safeSite = escapeHtml(siteUrl);
  const safeHost = escapeHtml(formatSiteHost(siteUrl));
  const logoUrl = `${safeSite}/api/icon/192${logoVersion ? `?v=${logoVersion}` : ''}`;

  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${escapeHtml(heading)} — ${safeApp}</title>
</head>
<body style="margin:0;padding:0;background-color:#f2f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;color:#0f172a;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f2f5f9;padding:32px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background-color:#ffffff;border-radius:22px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 10px 30px rgba(15,23,42,0.06);">
          <tr>
            <td style="height:5px;background:linear-gradient(90deg,#18c29c 0%,#0ea5e9 100%);background-color:#18c29c;font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:30px 32px 12px 32px;text-align:center;">
              <a href="${safeSite}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;display:inline-block;">
                <img src="${logoUrl}" width="60" height="60" alt="${safeApp}" style="display:block;margin:0 auto;width:60px;height:60px;border-radius:16px;border:0;background-color:#0f172a;color:#ffffff;font-weight:700;font-size:20px;line-height:60px;text-align:center;" />
              </a>
              <div style="margin-top:12px;">
                <a href="${safeSite}" target="_blank" rel="noopener noreferrer" style="color:#0f172a;text-decoration:none;font-size:19px;font-weight:800;letter-spacing:-0.01em;">${safeApp}</a>
              </div>
              <div style="margin-top:8px;">
                <span style="display:inline-block;padding:4px 11px;border-radius:999px;background-color:#ecfdf5;color:#0d9488;font-size:12px;font-weight:600;letter-spacing:0.02em;">${escapeHtml(badgeText)}</span>
              </div>
              <h1 style="margin:18px 0 0 0;font-size:22px;line-height:1.3;font-weight:700;color:#0f172a;">${escapeHtml(heading)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:12px 32px 28px 32px;font-size:15px;line-height:1.6;color:#334155;">
              ${innerHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px 26px 32px;background-color:#f8fafc;border-top:1px solid #e2e8f0;text-align:center;">
              <div style="font-size:12px;line-height:1.55;color:#64748b;margin-bottom:10px;">
                ${escapeHtml(footerNote)}
              </div>
              <a href="${safeSite}" target="_blank" rel="noopener noreferrer" style="display:inline-block;color:#0d9488;text-decoration:none;font-size:13px;font-weight:600;">
                Перейти в ${safeApp} (${safeHost}) →
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

const PURPOSE_META: Record<
  EmailCodePurpose,
  {
    badge: string;
    heading: string;
    subject: (code: string, appName: string) => string;
    intro: (appName: string) => string;
    footer: string;
  }
> = {
  login_2fa: {
    badge: 'Подтверждение входа', heading: 'Вход в аккаунт',
    subject: (code, app) => `${code} — код входа в ${app}`,
    intro: app => `Для входа в ${app} после проверки пароля введите этот код:`,
    footer: 'Если это не вы, смените пароль и завершите неизвестные сеансы.',
  },
  manage_2fa: {
    badge: 'Защита аккаунта', heading: 'Двухэтапная проверка',
    subject: (code, app) => `${code} — настройка защиты ${app}`,
    intro: app => `Подтвердите изменение двухэтапной проверки в ${app}:`,
    footer: 'Если вы не меняли защиту, никому не сообщайте код.',
  },
  register: {
    badge: 'Регистрация',
    heading: 'Подтвердите вашу почту',
    subject: (code, app) => `${code} — код регистрации в ${app}`,
    intro: (app) => `Добро пожаловать в ${app}! Введите этот 6-значный код на странице регистрации, чтобы завершить создание аккаунта:`,
    footer: 'Если вы не создавали аккаунт, просто проигнорируйте это письмо.',
  },
  bind_email: {
    badge: 'Безопасность аккаунта',
    heading: 'Привязка электронной почты',
    subject: (code, app) => `${code} — код привязки почты в ${app}`,
    intro: (app) => `Вы указали этот адрес для защиты аккаунта в ${app}. Введите код подтверждения в приложении:`,
    footer: 'Если это были не вы, ничего делать не нужно — без кода почта не будет привязана.',
  },
  change_password: {
    badge: 'Безопасность аккаунта',
    heading: 'Подтверждение смены пароля',
    subject: (code, app) => `${code} — подтверждение смены пароля в ${app}`,
    intro: (app) => `Для смены пароля вашего аккаунта в ${app} введите этот одноразовый код подтверждения:`,
    footer: 'Если вы не запрашивали смену пароля, немедленно проверьте активные сеансы в настройках.',
  },
  reset_password: {
    badge: 'Восстановление доступа',
    heading: 'Сброс пароля аккаунта',
    subject: (code, app) => `${code} — код восстановления пароля в ${app}`,
    intro: (app) => `Мы получили запрос на восстановление пароля в ${app}. Введите этот код на экране входа, чтобы задать новый пароль:`,
    footer: 'Если вы не запрашивали сброс пароля, просто проигнорируйте письмо — ваш текущий пароль останется прежним.',
  },
  transfer_owner: {
    badge: 'Главный администратор',
    heading: 'Передача главных прав',
    subject: (code, app) => `${code} — подтверждение передачи главных прав в ${app}`,
    intro: (app) => `Вы подтверждаете передачу статуса главного администратора в ${app} другому пользователю. Введите этот код в окне подтверждения:`,
    footer: 'Если вы не запрашивали передачу прав, срочно смените пароль и завершите чужие сессии.',
  },
};

export function renderVerificationEmail(opts: {
  purpose: EmailCodePurpose;
  code: string;
  recipientName?: string;
  siteOrigin?: string | null;
}): { subject: string; text: string; html: string } {
  const s = getSettings();
  const appName = s.appName || 'TimbaGram';
  const siteUrl = resolveSiteUrl(opts.siteOrigin);
  const meta = PURPOSE_META[opts.purpose];
  const greeting = opts.recipientName?.trim() ? `Здравствуйте, ${opts.recipientName.trim()}!` : 'Здравствуйте!';
  const subject = meta.subject(opts.code, appName);

  const innerHtml = `
    <p style="margin:0 0 12px 0;text-align:center;color:#475569;">${escapeHtml(greeting)}</p>
    <p style="margin:0 0 22px 0;text-align:center;color:#334155;">${escapeHtml(meta.intro(appName))}</p>
    <div style="margin:0 auto 20px auto;max-width:300px;padding:18px 20px;border-radius:16px;background-color:#f0fdfa;border:1.5px solid #99f6e4;text-align:center;">
      <div style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:34px;line-height:1.15;font-weight:800;letter-spacing:9px;color:#0f172a;padding-left:9px;user-select:all;">${escapeHtml(opts.code)}</div>
    </div>
    <p style="margin:0;text-align:center;font-size:13px;color:#64748b;">
      Код действителен <strong>10 минут</strong>. Никому не сообщайте его.
    </p>
  `;

  const html = renderEmailShell({
    appName,
    siteUrl,
    logoVersion: s.logoVersion,
    preheader: `Ваш код подтверждения: ${opts.code} (действует 10 минут)`,
    badgeText: meta.badge,
    heading: meta.heading,
    innerHtml,
    footerNote: meta.footer,
  });

  const text = [
    `${greeting}`,
    '',
    meta.intro(appName),
    '',
    `Код подтверждения: ${opts.code}`,
    'Код действителен 10 минут.',
    '',
    meta.footer,
    `${appName}: ${siteUrl}`,
  ].join('\n');

  return { subject, text, html };
}

export function renderCampaignEmail(opts: {
  subject: string;
  heading?: string;
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
  siteOrigin?: string | null;
}): { subject: string; text: string; html: string } {
  const s = getSettings();
  const appName = s.appName || 'TimbaGram';
  const siteUrl = resolveSiteUrl(opts.siteOrigin);
  const heading = opts.heading?.trim() || opts.subject.trim() || appName;

  const paragraphs = opts.body
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px 0;color:#334155;white-space:pre-line;">${escapeHtml(p.trim())}</p>`)
    .join('');

  let resolvedCtaUrl = opts.ctaUrl?.trim() || '';
  if (resolvedCtaUrl.startsWith('/')) resolvedCtaUrl = `${siteUrl}${resolvedCtaUrl}`;
  const ctaHtml =
    opts.ctaLabel?.trim() && resolvedCtaUrl
      ? `<div style="margin:24px 0 6px 0;text-align:center;">
          <a href="${escapeHtml(resolvedCtaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;border-radius:12px;background-color:#18c29c;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;">
            ${escapeHtml(opts.ctaLabel.trim())}
          </a>
        </div>`
      : '';

  const html = renderEmailShell({
    appName,
    siteUrl,
    logoVersion: s.logoVersion,
    preheader: opts.body.trim().slice(0, 140),
    badgeText: 'Уведомление',
    heading,
    innerHtml: `${paragraphs}${ctaHtml}`,
    footerNote: `Это информационное сообщение от администрации ${appName}.`,
  });

  const textParts = [heading, '', opts.body.trim()];
  if (opts.ctaLabel?.trim() && resolvedCtaUrl) {
    textParts.push('', `${opts.ctaLabel.trim()}: ${resolvedCtaUrl}`);
  }
  textParts.push('', `${appName}: ${siteUrl}`);

  return { subject: opts.subject.trim(), text: textParts.join('\n'), html };
}

export async function sendMail(mail: OutgoingMail): Promise<void> {
  if (testSender) {
    await testSender(mail);
    return;
  }
  if (!isSmtpConfigured()) {
    throw new HttpError(503, 'smtp_not_configured', 'Почтовый сервер (SMTP) ещё не настроен в .env');
  }
  const s = getSettings();
  try {
    await getTransport().sendMail({
      from: smtpFromAddress(s.appName),
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'SMTP error';
    throw new HttpError(502, 'smtp_send_failed', `Не удалось отправить письмо: ${detail}`);
  }
}

export async function verifySmtpConnection(): Promise<void> {
  if (testSender) return;
  if (!isSmtpConfigured()) {
    throw new HttpError(503, 'smtp_not_configured', 'Почтовый сервер (SMTP) не настроен в .env');
  }
  try {
    await getTransport().verify();
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'SMTP error';
    throw new HttpError(502, 'smtp_verify_failed', `Ошибка подключения к SMTP: ${detail}`);
  }
}

// ---------- 6-digit verification codes ----------

function codeSecret(): string {
  if (cachedHmacSecret && cachedHmacSecret.dbRef === db) return cachedHmacSecret.secret;
  const row = db.prepare(`SELECT value FROM app_settings WHERE key = 'email_code_secret'`).get() as { value: string } | undefined;
  let secret: string;
  if (row) {
    secret = JSON.parse(row.value) as string;
  } else {
    secret = crypto.randomBytes(32).toString('hex');
    db.prepare(`INSERT INTO app_settings (key, value) VALUES ('email_code_secret', ?)`).run(JSON.stringify(secret));
  }
  cachedHmacSecret = { dbRef: db, secret };
  return secret;
}

function hashEmailCode(email: string, purpose: EmailCodePurpose, code: string): string {
  return crypto
    .createHmac('sha256', codeSecret())
    .update(`${email.trim().toLowerCase()}|${purpose}|${code.trim()}`)
    .digest('hex');
}

function safeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

interface EmailCodeRow {
  id: number;
  email: string;
  purpose: EmailCodePurpose;
  user_id: number | null;
  code_hash: string;
  attempts: number;
  expires_at: number;
  used_at: number | null;
  created_at: number;
}

export async function sendVerificationCode(opts: {
  email: string;
  purpose: EmailCodePurpose;
  userId?: number | null;
  recipientName?: string;
  siteOrigin?: string | null;
}): Promise<{ cooldownSec: number; expiresInSec: number }> {
  if (!isEmailActive()) {
    throw new HttpError(503, 'smtp_not_configured', 'Почтовый сервер (SMTP) ещё не настроен в .env');
  }
  const normEmail = opts.email.trim().toLowerCase();
  const t = now();

  // Opportunistic cleanup of expired codes older than 24h
  db.prepare('DELETE FROM email_codes WHERE expires_at < ?').run(t - 86400_000);

  const recent = db
    .prepare('SELECT created_at FROM email_codes WHERE email = ? AND purpose = ? ORDER BY id DESC LIMIT 1')
    .get(normEmail, opts.purpose) as { created_at: number } | undefined;
  if (recent && t - recent.created_at < EMAIL_CODE_COOLDOWN_MS) {
    const retryAfterSec = Math.max(1, Math.ceil((EMAIL_CODE_COOLDOWN_MS - (t - recent.created_at)) / 1000));
    throw new HttpError(
      429,
      'email_cooldown',
      `Повторно отправить код можно через ${retryAfterSec} сек.`,
      { retryAfterSec },
    );
  }

  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  const hash = hashEmailCode(normEmail, opts.purpose, code);
  const expiresAt = t + EMAIL_CODE_TTL_MS;

  const insertRes = db
    .prepare(
      `INSERT INTO email_codes (email, purpose, user_id, code_hash, attempts, expires_at, created_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`,
    )
    .run(normEmail, opts.purpose, opts.userId ?? null, hash, expiresAt, t);
  const insertedId = Number(insertRes.lastInsertRowid);

  try {
    const rendered = renderVerificationEmail({
      purpose: opts.purpose,
      code,
      recipientName: opts.recipientName,
      siteOrigin: opts.siteOrigin,
    });
    await sendMail({
      to: normEmail,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });
    // Invalidate any previous unused codes for this email+purpose once the new one succeeded
    db.prepare('UPDATE email_codes SET used_at = ? WHERE email = ? AND purpose = ? AND id != ? AND used_at IS NULL').run(
      t,
      normEmail,
      opts.purpose,
      insertedId,
    );
  } catch (err) {
    // Roll back this code row so the user can retry immediately after fixing an address or transient SMTP error
    db.prepare('DELETE FROM email_codes WHERE id = ?').run(insertedId);
    throw err;
  }

  return {
    cooldownSec: Math.round(EMAIL_CODE_COOLDOWN_MS / 1000),
    expiresInSec: Math.round(EMAIL_CODE_TTL_MS / 1000),
  };
}

export function verifyEmailCode(opts: {
  email: string;
  purpose: EmailCodePurpose;
  code: string;
  consume: boolean;
}): EmailCodeRow {
  const normEmail = opts.email.trim().toLowerCase();
  const t = now();
  const row = db
    .prepare('SELECT * FROM email_codes WHERE email = ? AND purpose = ? AND used_at IS NULL ORDER BY id DESC LIMIT 1')
    .get(normEmail, opts.purpose) as EmailCodeRow | undefined;

  if (!row) {
    throw badRequest('Код не найден или уже использован — запросите новый код', 'invalid_email_code');
  }
  if (row.expires_at < t) {
    throw badRequest('Срок действия кода истёк — запросите новый код', 'email_code_expired');
  }
  if (row.attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
    throw badRequest('Слишком много неверных попыток — запросите новый код', 'email_code_attempts');
  }

  const expectedHash = hashEmailCode(normEmail, opts.purpose, opts.code);
  if (!safeHexEqual(row.code_hash, expectedHash)) {
    const nextAttempts = row.attempts + 1;
    db.prepare('UPDATE email_codes SET attempts = ? WHERE id = ?').run(nextAttempts, row.id);
    const left = EMAIL_CODE_MAX_ATTEMPTS - nextAttempts;
    throw badRequest(
      left > 0 ? `Неверный код подтверждения (осталось попыток: ${left})` : 'Слишком много неверных попыток — запросите новый код',
      'invalid_email_code',
    );
  }

  if (opts.consume) {
    db.prepare('UPDATE email_codes SET used_at = ? WHERE id = ?').run(t, row.id);
  }
  return row;
}
