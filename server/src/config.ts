import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');

try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  // no .env — use defaults / real env
}
// keys shared with the PupsoBank bot; anything set in .env or the environment wins
try {
  process.loadEnvFile(path.join(root, 'server', 'pupsobank.env'));
} catch {
  // not there
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '0.0.0.0',
  dataDir: path.resolve(root, process.env.DATA_DIR ?? 'data'),
  publicDir: path.resolve(root, process.env.PUBLIC_DIR ?? 'client/dist'),
  adminPassword: process.env.ADMIN_PASSWORD ?? 'admin12345',
  sessionDays: 180,
  /** contact for push services (VAPID "subject"): mailto: or https: URL */
  pushContact: process.env.PUSH_CONTACT ?? 'mailto:timbagram@example.com',
  /** https address of the site; pages opened over plain http offer to switch to it */
  publicUrl: process.env.PUBLIC_URL?.trim().replace(/\/+$/, '') || null,
  /**
   * PupsoBank database. Point it at the VK bot's pbank.db to share one bank between the bot and
   * the messenger; by default the messenger keeps its own bank next to its database.
   */
  pupsobankDb: process.env.PUPSOBANK_DB?.trim() || '',
  /** the bank's own account (ADMIN_ID of the VK bot): fees go there, promo codes are paid from it */
  pupsobankAdminId: Number(process.env.PUPSOBANK_ADMIN_ID) || null,
  /** GigaChat authorization key (GC_API of the VK bot): support chat and УмныйТим */
  gigachatKey: (process.env.GC_API ?? process.env.GIGACHAT_KEY ?? '').trim(),
  gigachatScope: process.env.GIGACHAT_SCOPE?.trim() || 'GIGACHAT_API_PERS',
  /** optional PEM with the Russian Trusted Root CA; set = GigaChat certificates are verified */
  gigachatCaFile: process.env.GIGACHAT_CA_FILE?.trim() || '',
};

export const uploadsDir = () => path.join(config.dataDir, 'uploads');
