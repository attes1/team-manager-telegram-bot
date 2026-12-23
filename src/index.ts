import { createBot, setCommands } from './bot/index';
import { runMigrations } from './db/migrate';
import { scheduleBackup, startScheduler } from './scheduler';

const main = async () => {
  await runMigrations();

  const bot = createBot();
  const backup = scheduleBackup();

  console.log('Starting bot...');
  const polling = bot.start({
    // Enable reaction updates (not included by default)
    allowed_updates: ['message', 'edited_message', 'callback_query', 'message_reaction'],
    onStart: async (botInfo) => {
      console.log(`Bot @${botInfo.username} started successfully`);
      await setCommands(bot);
      console.log('Commands registered');
      await startScheduler(bot);
    },
  });
  // The backup's timer would keep the process up without a working bot
  await polling.finally(() => backup?.task.stop());
};

main().catch(console.error);
