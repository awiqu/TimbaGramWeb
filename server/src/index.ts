import os from 'node:os';
import path from 'node:path';
import { buildApp } from './app.js';
import { config } from './config.js';
import { startCleanupTimer, startExpiryTimer } from './services/messages.js';
import { startScheduledTimer } from './services/scheduled.js';
import { startReminderTimer } from './services/reminders.js';
import { startPollTimer } from './services/polls.js';
import { attachSocket } from './socket.js';
import { startPremiumBonusTimer } from './bank/bank.js';
import { startBotTimer, startWeatherTimer } from './bots/index.js';
import { applyPendingDatabaseRestore, discardPendingDatabaseRestore } from './services/databaseMaintenance.js';

const dbFile = path.join(config.dataDir, 'timbagram.db');
let restoreFailed = false;
try {
  if (await applyPendingDatabaseRestore(dbFile)) console.log('SQLite восстановлена из резервной копии');
} catch (error) {
  restoreFailed = true;
  console.error('Не удалось восстановить SQLite:', error);
  discardPendingDatabaseRestore(dbFile);
}

const app = await buildApp({
  dbFile, logger: true, restoreFailed,
  restartDatabase: process.execve && (() => {
    try {
      process.execve!(process.execPath, [process.execPath, ...process.execArgv, ...process.argv.slice(1)], process.env);
    } catch (error) {
      app.log.error(error, 'Не удалось перезапустить TimbaGram для восстановления SQLite');
    }
  }),
});
attachSocket(app.server);
startPollTimer();
startCleanupTimer();
startExpiryTimer();
startScheduledTimer();
startReminderTimer();
startPremiumBonusTimer();
startBotTimer();
startWeatherTimer();
await app.listen({ port: config.port, host: config.host });

const lan = Object.values(os.networkInterfaces())
  .flat()
  .filter((i) => i && i.family === 'IPv4' && !i.internal)
  .map((i) => `http://${i!.address}:${config.port}`);
if (!process.env.ADMIN_PASSWORD) {
  console.warn('\n  ⚠ ADMIN_PASSWORD не задан — у @admin пароль по умолчанию "admin12345". Смените его в настройках профиля.');
}
console.log(`\n  TimbaGram запущен:\n    http://localhost:${config.port}\n${lan.map((u) => `    ${u}`).join('\n')}\n`);
