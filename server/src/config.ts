import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');

try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {
  // no .env — use defaults / real env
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
};

export const uploadsDir = () => path.join(config.dataDir, 'uploads');
