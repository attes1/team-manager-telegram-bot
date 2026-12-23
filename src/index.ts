import * as Sentry from '@sentry/node';
import { createBot, setCommands } from './bot/index';
import { runMigrations } from './db/migrate';
import { scheduleBackup, startScheduler } from './scheduler';

const main = async () => {
  await runMigrations();

  const bot = createBot();
  scheduleBackup();

  console.log('Starting bot...');
  await bot.start({
    // Enable reaction updates (not included by default)
    allowed_updates: ['message', 'edited_message', 'callback_query', 'message_reaction'],
    onStart: async (botInfo) => {
      console.log(`Bot @${botInfo.username} started successfully`);
      await setCommands(bot);
      console.log('Commands registered');
      await startScheduler(bot);
    },
  });
};

main().catch(async (error) => {
  console.error(error);
  await Sentry.flush(2000);
  // Railway restarts the bot only after a failure, and scheduled tasks would keep the process up
  process.exit(1);
});
