import type { Bot } from 'grammy';
import type { BotContext } from '@/bot/context';
import { adminCommand } from '@/bot/middleware';
import { groupTypeSchema, languageSchema } from '@/lib/schemas';
import { refreshScheduler } from '@/scheduler';
import { getConfig } from '@/services/config';
import { getGroup, getTeamGroup, registerGroup, setGroupType } from '@/services/group';
import { getActiveSeason } from '@/services/season';
import { commandDefinitions, publicCommandDefinitions } from '../definitions';

export const registerGroupCommands = (bot: Bot<BotContext>) => {
  bot.command(
    'setgrouptype',
    adminCommand(async (ctx) => {
      const { db, i18n } = ctx;
      const chatId = ctx.chat?.id;
      const chatType = ctx.chat?.type;
      const chatTitle = ctx.chat && 'title' in ctx.chat ? ctx.chat.title : undefined;
      const args = ctx.match?.toString().trim().toLowerCase() ?? '';

      // Must be used in a group
      if (!chatId || (chatType !== 'group' && chatType !== 'supergroup')) {
        return ctx.reply(i18n.group.notInGroup);
      }

      // Validate type argument
      const result = groupTypeSchema.safeParse(args);
      if (!result.success) {
        return ctx.reply(i18n.group.usage);
      }

      // Auto-register group if not already registered
      const group = await getGroup(db, chatId);
      if (!group) {
        await registerGroup(db, chatId, chatTitle);
      }

      const newType = result.data;

      // Remember old team group before it gets demoted
      const oldTeamGroup = newType === 'team' ? await getTeamGroup(db) : undefined;

      await setGroupType(db, chatId, newType);
      await refreshScheduler();

      // Update command menu for this group based on type
      const season = await getActiveSeason(db);
      if (season) {
        const config = await getConfig(db, season.id);
        const lang = languageSchema.catch('en').parse(config?.language);
        try {
          if (newType === 'team') {
            await ctx.api.setMyCommands(commandDefinitions[lang], {
              scope: { type: 'chat', chat_id: chatId },
            });
          } else if (config?.publicCommandMenu === 'on') {
            await ctx.api.setMyCommands(publicCommandDefinitions[lang], {
              scope: { type: 'chat', chat_id: chatId },
            });
          } else {
            await ctx.api.setMyCommands([], {
              scope: { type: 'chat', chat_id: chatId },
            });
          }
        } catch {
          // Group may not support command scope
        }

        // Sync demoted team group's menu to public commands
        if (oldTeamGroup && oldTeamGroup.telegramId !== chatId) {
          const publicCommands =
            config?.publicCommandMenu === 'on' ? publicCommandDefinitions[lang] : [];
          try {
            await ctx.api.setMyCommands(publicCommands, {
              scope: { type: 'chat', chat_id: oldTeamGroup.telegramId },
            });
          } catch {
            // Old group may no longer be accessible
          }
        }
      }

      if (newType === 'team') {
        return ctx.reply(i18n.group.setTeam);
      }
      return ctx.reply(i18n.group.setPublic);
    }),
  );
};
