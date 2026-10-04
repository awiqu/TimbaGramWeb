import { botfather } from './botfather.js';
import { registerBuiltin } from './builtin.js';
import { seedBuiltinBots } from './manage.js';
import { testbot } from './testbot.js';
import { installBotHooks } from './updates.js';

export { startBotTimer } from './updates.js';

/** Bots start with the messenger: the hooks that tell them about chats, @BotFather and @testbot. */
export async function initBots() {
  installBotHooks();
  registerBuiltin('botfather', botfather);
  registerBuiltin('testbot', testbot);
  await seedBuiltinBots();
}
