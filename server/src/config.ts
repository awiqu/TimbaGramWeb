import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');

try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  // no .env — use defaults / real env
}
// keys moved over from the PupsoBank bot (GC_API); anything set in .env or the environment wins
try {
  process.loadEnvFile(path.join(root, 'server', 'pupsobank.env'));
} catch {
  // not there
}

const dataDir = path.resolve(root, process.env.DATA_DIR ?? 'data');
const aiConcurrency = Number(process.env.AI_MAX_CONCURRENT ?? '8');

/**
 * Docker shares this file with coturn. Keeping the random secret in the data volume means TURN
 * works after the first start without committing a relay password to the repository or requiring
 * an extra deployment step. An explicit TURN_SECRET always wins (external TURN setups do not need
 * the file at all).
 */
function turnSecretFromEnvOrFile(): string {
  const configured = process.env.TURN_SECRET?.trim();
  if (configured) return configured;
  const configuredFile = process.env.TURN_SECRET_FILE?.trim();
  if (!configuredFile) return '';
  const file = path.resolve(root, configuredFile);
  const prepareForTurn = () => {
    // The official coturn image runs as `nobody` (65534), while the application container runs as
    // root. Give only that account the generated file; outside Docker TURN_SECRET_UID is unset.
    const uid = Number(process.env.TURN_SECRET_UID);
    if (Number.isSafeInteger(uid) && uid >= 0) {
      try {
        fs.chownSync(file, uid, uid);
      } catch (e) {
        // Root-squashed volumes cannot chown. The relay still has to be able to start; the data
        // directory itself remains private to the server, so use a readable file as a fallback.
        const code = (e as NodeJS.ErrnoException).code;
        if (code === 'EPERM' || code === 'EACCES') return fs.chmodSync(file, 0o644);
        throw e;
      }
    }
    fs.chmodSync(file, 0o600);
  };
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (saved) {
      prepareForTurn();
      return saved;
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }

  const generated = crypto.randomBytes(32).toString('base64url');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(file, `${generated}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    prepareForTurn();
    return generated;
  } catch (e) {
    // A second process may have created it between readFile and writeFile. Use its value rather
    // than replacing it: the application and coturn must always keep exactly the same secret.
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (saved) {
      prepareForTurn();
      return saved;
    }
    fs.writeFileSync(file, `${generated}\n`, { encoding: 'utf8', mode: 0o600 });
    prepareForTurn();
    return generated;
  }
}

const sharedTurnSecret = turnSecretFromEnvOrFile();
// TURN_URLS usually points to somebody else's service. Do not send HMAC credentials made with
// our automatic local secret to it; fixed TURN_USERNAME/TURN_PASSWORD must be used in that case.
const turnSecret = process.env.TURN_URLS?.trim() && !process.env.TURN_SECRET?.trim() ? '' : sharedTurnSecret;
const turnDomain = process.env.DOMAIN?.trim();

export const config = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '0.0.0.0',
  dataDir,
  publicDir: path.resolve(root, process.env.PUBLIC_DIR ?? 'client/dist'),
  adminPassword: process.env.ADMIN_PASSWORD ?? 'admin12345',
  /** the PIN of /secret/blooms (a tower defence game) */
  bloomsPassword: process.env.BLOOMS_PASSWORD?.trim() || '5638',
  /** тестовый сервер (docker-compose: TEST_DATA=1): пустая база наполняется тестовыми данными */
  testData: process.env.TEST_DATA === '1',
  sessionDays: 180,
  /** contact for push services (VAPID "subject"): mailto: or https: URL */
  pushContact: process.env.PUSH_CONTACT ?? 'mailto:timbagram@example.com',
  /** https address of the site; pages opened over plain http offer to switch to it */
  publicUrl: process.env.PUBLIC_URL?.trim().replace(/\/+$/, '') || null,
  /** GigaChat authorization key (GC_API, as in the PupsoBank bot): support chat */
  gigachatKey: (process.env.GC_API ?? process.env.GIGACHAT_KEY ?? '').trim(),
  /** polza.ai, an OpenAI compatible API (voice transcription) */
  polzaKey: (process.env.POLZA_API_KEY ?? process.env.POLZA_KEY ?? '').trim(),
  polzaBaseUrl: (process.env.POLZA_BASE_URL?.trim() || 'https://polza.ai/api/v1').replace(/\/+$/, ''),
  polzaModel: process.env.POLZA_MODEL?.trim() || 'deepseek/deepseek-v4-flash',
  /**
   * Voice transcription: any OpenAI compatible /audio/transcriptions endpoint.
   * By default the polza.ai key and address, model openai/whisper-large-v3-turbo.
   */
  transcribeKey: (process.env.TRANSCRIBE_API_KEY ?? '').trim() || (process.env.POLZA_API_KEY ?? process.env.POLZA_KEY ?? '').trim() || (process.env.GROQ_API_KEY ?? '').trim(),
  // the polza.ai key and address serve the transcription; Groq only when it is the sole key
  transcribeBaseUrl: (
    process.env.TRANSCRIBE_BASE_URL?.trim() ||
    (!(process.env.TRANSCRIBE_API_KEY || process.env.POLZA_API_KEY || process.env.POLZA_KEY) && process.env.GROQ_API_KEY
      ? 'https://api.groq.com/openai/v1'
      : process.env.POLZA_BASE_URL?.trim() || 'https://polza.ai/api/v1')
  ).replace(/\/+$/, ''),
  transcribeModel:
    process.env.TRANSCRIBE_MODEL?.trim() ||
    (!(process.env.TRANSCRIBE_API_KEY || process.env.POLZA_API_KEY || process.env.POLZA_KEY) && process.env.GROQ_API_KEY
      ? 'whisper-large-v3-turbo'
      : 'openai/whisper-large-v3-turbo'),
  /** Separate text provider overrides; empty key/address retain transcription fallback. */
  aiKey: process.env.AI_API_KEY?.trim() || '',
  aiBaseUrl: process.env.AI_BASE_URL?.trim().replace(/\/+$/, '') || '',
  aiModel: process.env.AI_MODEL?.trim() || 'openai/gpt-oss-20b',
  aiMaxConcurrent: Number.isSafeInteger(aiConcurrency) ? Math.max(1, Math.min(64, aiConcurrency)) : 8,
  /**
   * Calls: public STUN servers are enough when at least one side is not behind a strict NAT.
   * Docker also starts coturn and shares TURN_SECRET_FILE with it, so phones behind carrier NAT
   * can use a relay. A manually supplied TURN_SECRET or TURN_USERNAME/TURN_PASSWORD still works.
   */
  stunUrls: (process.env.STUN_URLS ?? 'stun:stun.l.google.com:19302,stun:stun.cloudflare.com:3478')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  turnUrls: (
    process.env.TURN_URLS?.trim() ||
    (turnSecret && turnDomain ? `turn:${turnDomain}:3478?transport=udp,turn:${turnDomain}:3478?transport=tcp` : '')
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  turnSecret,
  turnUsername: (process.env.TURN_USERNAME ?? '').trim(),
  turnPassword: (process.env.TURN_PASSWORD ?? '').trim(),
  /** bots: webhooks and files "by link" may point to internal addresses (a bot on the same machine); off by default */
  botAllowPrivate: process.env.BOT_ALLOW_PRIVATE_URLS === '1',
  gigachatScope: process.env.GIGACHAT_SCOPE?.trim() || 'GIGACHAT_API_PERS',
  /** optional PEM with the Russian Trusted Root CA; set = GigaChat certificates are verified */
  gigachatCaFile: process.env.GIGACHAT_CA_FILE?.trim() || '',
  /** SMTP settings (e.g. Timeweb Mail: smtp.timeweb.ru:465 SSL/TLS, works directly from Russia without VPN) */
  smtpHost: (process.env.SMTP_HOST ?? '').trim(),
  smtpPort: Number(process.env.SMTP_PORT || 465),
  smtpSecure:
    process.env.SMTP_SECURE !== undefined && process.env.SMTP_SECURE.trim() !== ''
      ? ['1', 'true', 'yes', 'on'].includes(process.env.SMTP_SECURE.trim().toLowerCase())
      : Number(process.env.SMTP_PORT || 465) === 465,
  smtpUser: (process.env.SMTP_USER ?? '').trim(),
  smtpPass: process.env.SMTP_PASS ?? '',
  smtpFrom: (process.env.SMTP_FROM ?? '').trim(),
};

let emailTestOverride = false;
export const setEmailTestOverride = (on: boolean) => {
  emailTestOverride = on;
};
export const isSmtpConfigured = () => emailTestOverride || Boolean(config.smtpHost && config.smtpUser && config.smtpPass);

export const uploadsDir = () => path.join(config.dataDir, 'uploads');
