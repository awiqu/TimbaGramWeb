import { registerBuiltin } from './builtin.js';
import { seedBuiltinBots } from './manage.js';
import { grantPremium, premiumbot } from './premiumbot.js';
import { testbot } from './testbot.js';
import { installBotHooks } from './updates.js';
import { registerPaidHook } from './wallet.js';

export { startBotTimer } from './updates.js';

/** Bots start with the messenger: the hooks that tell them about chats, the built-in bots. */
export async function initBots() {
  installBotHooks();
  registerBuiltin('testbot', testbot);
  registerBuiltin('premiumbot', premiumbot);
  registerPaidHook('premiumbot', grantPremium);
  await seedBuiltinBots();
}
