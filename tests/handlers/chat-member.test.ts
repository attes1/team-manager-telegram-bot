import { createTestDb } from '@tests/helpers';
import { mockDb } from '@tests/setup';
import type { ChatMemberUpdated, Update } from 'grammy/types';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { publicCommandDefinitions } from '@/bot/commands/definitions';
import { registerChatMemberHandlers } from '@/bot/handlers/chat-member';
import { updateConfig } from '@/services/config';
import { getGroup } from '@/services/group';
import { startSeason } from '@/services/season';
import { createTestBot } from '../commands/helpers';

const GROUP_ID = -100999;

const createChatMemberUpdate = (chatId: number, newStatus: string, oldStatus: string): Update => ({
  update_id: 1,
  my_chat_member: {
    chat: { id: chatId, type: 'supergroup', title: 'Test Group' },
    from: { id: 1, is_bot: false, first_name: 'User' },
    date: Math.floor(Date.now() / 1000),
    old_chat_member: {
      user: { id: 1, is_bot: true, first_name: 'Bot' },
      status: oldStatus,
    },
    new_chat_member: {
      user: { id: 1, is_bot: true, first_name: 'Bot' },
      status: newStatus,
    },
  } as ChatMemberUpdated,
});

describe('chat member handler - command menu on join', () => {
  beforeEach(async () => {
    mockDb.db = await createTestDb();
  });

  afterEach(async () => {
    await mockDb.db.destroy();
  });

  test('sets public command menu when bot joins and public_command_menu=on', async () => {
    await startSeason(mockDb.db, 'Test Season');

    const { bot, calls } = createTestBot();
    registerChatMemberHandlers(bot);

    const update = createChatMemberUpdate(GROUP_ID, 'member', 'left');
    await bot.handleUpdate(update);

    const group = await getGroup(mockDb.db, GROUP_ID);
    expect(group).toBeDefined();

    const setCommandsCalls = calls.filter((c) => c.method === 'setMyCommands');
    expect(setCommandsCalls).toHaveLength(1);
    expect(setCommandsCalls[0].payload).toEqual({
      commands: publicCommandDefinitions.en,
      scope: { type: 'chat', chat_id: GROUP_ID },
    });
  });

  test('sets empty command menu when bot joins and public_command_menu=off', async () => {
    const season = await startSeason(mockDb.db, 'Test Season');
    await updateConfig(mockDb.db, season.id, 'publicCommandMenu', 'off');

    const { bot, calls } = createTestBot();
    registerChatMemberHandlers(bot);

    const update = createChatMemberUpdate(GROUP_ID, 'member', 'left');
    await bot.handleUpdate(update);

    const group = await getGroup(mockDb.db, GROUP_ID);
    expect(group).toBeDefined();

    const setCommandsCalls = calls.filter((c) => c.method === 'setMyCommands');
    expect(setCommandsCalls).toHaveLength(1);
    expect(setCommandsCalls[0].payload).toEqual({
      commands: [],
      scope: { type: 'chat', chat_id: GROUP_ID },
    });
  });

  test('does not set commands when no active season', async () => {
    const { bot, calls } = createTestBot();
    registerChatMemberHandlers(bot);

    const update = createChatMemberUpdate(GROUP_ID, 'member', 'left');
    await bot.handleUpdate(update);

    const setCommandsCalls = calls.filter((c) => c.method === 'setMyCommands');
    expect(setCommandsCalls).toHaveLength(0);
  });
});
