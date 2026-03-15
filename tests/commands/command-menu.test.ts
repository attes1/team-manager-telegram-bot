import { createTestDb } from '@tests/helpers';
import { mockDb } from '@tests/setup';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { registerGroupCommands } from '@/bot/commands/admin/group';
import { commandDefinitions, publicCommandDefinitions } from '@/bot/commands/definitions';
import { updateConfig } from '@/services/config';
import { registerGroup, setGroupType } from '@/services/group';
import { startSeason } from '@/services/season';
import { createCommandUpdate, createTestBot } from './helpers';

const TEST_ADMIN_ID = 123456;
const OLD_TEAM_GROUP_ID = -100111;
const NEW_TEAM_GROUP_ID = -100222;
const PUBLIC_GROUP_ID = -100333;

describe('command menu sync on /setgrouptype', () => {
  beforeEach(async () => {
    mockDb.db = await createTestDb();
  });

  afterEach(async () => {
    await mockDb.db.destroy();
  });

  test('sets full command menu when setting group to team', async () => {
    await startSeason(mockDb.db, 'Test Season');
    await registerGroup(mockDb.db, NEW_TEAM_GROUP_ID, 'New Team');

    const { bot, calls } = createTestBot();
    registerGroupCommands(bot);

    const update = createCommandUpdate('/setgrouptype team', TEST_ADMIN_ID, NEW_TEAM_GROUP_ID);
    await bot.handleUpdate(update);

    const setCommandsCalls = calls.filter((c) => c.method === 'setMyCommands');
    expect(setCommandsCalls).toHaveLength(1);
    expect(setCommandsCalls[0].payload).toEqual({
      commands: commandDefinitions.en,
      scope: { type: 'chat', chat_id: NEW_TEAM_GROUP_ID },
    });
  });

  test('syncs demoted team group menu to public commands', async () => {
    await startSeason(mockDb.db, 'Test Season');
    await registerGroup(mockDb.db, OLD_TEAM_GROUP_ID, 'Old Team');
    await setGroupType(mockDb.db, OLD_TEAM_GROUP_ID, 'team');
    await registerGroup(mockDb.db, NEW_TEAM_GROUP_ID, 'New Team');

    const { bot, calls } = createTestBot();
    registerGroupCommands(bot);

    const update = createCommandUpdate('/setgrouptype team', TEST_ADMIN_ID, NEW_TEAM_GROUP_ID);
    await bot.handleUpdate(update);

    const setCommandsCalls = calls.filter((c) => c.method === 'setMyCommands');
    expect(setCommandsCalls).toHaveLength(2);

    // First call: new team group gets full menu
    expect(setCommandsCalls[0].payload).toEqual({
      commands: commandDefinitions.en,
      scope: { type: 'chat', chat_id: NEW_TEAM_GROUP_ID },
    });

    // Second call: old team group gets demoted to public menu
    expect(setCommandsCalls[1].payload).toEqual({
      commands: publicCommandDefinitions.en,
      scope: { type: 'chat', chat_id: OLD_TEAM_GROUP_ID },
    });
  });

  test('syncs demoted team group to empty menu when public_command_menu=off', async () => {
    const season = await startSeason(mockDb.db, 'Test Season');
    await updateConfig(mockDb.db, season.id, 'publicCommandMenu', 'off');
    await registerGroup(mockDb.db, OLD_TEAM_GROUP_ID, 'Old Team');
    await setGroupType(mockDb.db, OLD_TEAM_GROUP_ID, 'team');
    await registerGroup(mockDb.db, NEW_TEAM_GROUP_ID, 'New Team');

    const { bot, calls } = createTestBot();
    registerGroupCommands(bot);

    const update = createCommandUpdate('/setgrouptype team', TEST_ADMIN_ID, NEW_TEAM_GROUP_ID);
    await bot.handleUpdate(update);

    const setCommandsCalls = calls.filter((c) => c.method === 'setMyCommands');
    expect(setCommandsCalls).toHaveLength(2);

    // Old team group gets empty menu
    expect(setCommandsCalls[1].payload).toEqual({
      commands: [],
      scope: { type: 'chat', chat_id: OLD_TEAM_GROUP_ID },
    });
  });

  test('sets public command menu when setting group to public', async () => {
    await startSeason(mockDb.db, 'Test Season');
    await registerGroup(mockDb.db, PUBLIC_GROUP_ID, 'Public');
    await setGroupType(mockDb.db, PUBLIC_GROUP_ID, 'team');

    const { bot, calls } = createTestBot();
    registerGroupCommands(bot);

    const update = createCommandUpdate('/setgrouptype public', TEST_ADMIN_ID, PUBLIC_GROUP_ID);
    await bot.handleUpdate(update);

    const setCommandsCalls = calls.filter((c) => c.method === 'setMyCommands');
    expect(setCommandsCalls).toHaveLength(1);
    expect(setCommandsCalls[0].payload).toEqual({
      commands: publicCommandDefinitions.en,
      scope: { type: 'chat', chat_id: PUBLIC_GROUP_ID },
    });
  });

  test('sets empty menu when setting to public with public_command_menu=off', async () => {
    const season = await startSeason(mockDb.db, 'Test Season');
    await updateConfig(mockDb.db, season.id, 'publicCommandMenu', 'off');
    await registerGroup(mockDb.db, PUBLIC_GROUP_ID, 'Public');
    await setGroupType(mockDb.db, PUBLIC_GROUP_ID, 'team');

    const { bot, calls } = createTestBot();
    registerGroupCommands(bot);

    const update = createCommandUpdate('/setgrouptype public', TEST_ADMIN_ID, PUBLIC_GROUP_ID);
    await bot.handleUpdate(update);

    const setCommandsCalls = calls.filter((c) => c.method === 'setMyCommands');
    expect(setCommandsCalls).toHaveLength(1);
    expect(setCommandsCalls[0].payload).toEqual({
      commands: [],
      scope: { type: 'chat', chat_id: PUBLIC_GROUP_ID },
    });
  });

  test('does not sync old team group when same group is set to team again', async () => {
    await startSeason(mockDb.db, 'Test Season');
    await registerGroup(mockDb.db, NEW_TEAM_GROUP_ID, 'Team');
    await setGroupType(mockDb.db, NEW_TEAM_GROUP_ID, 'team');

    const { bot, calls } = createTestBot();
    registerGroupCommands(bot);

    const update = createCommandUpdate('/setgrouptype team', TEST_ADMIN_ID, NEW_TEAM_GROUP_ID);
    await bot.handleUpdate(update);

    const setCommandsCalls = calls.filter((c) => c.method === 'setMyCommands');
    // Only one call for the current group, no extra call for "old" group (it's the same)
    expect(setCommandsCalls).toHaveLength(1);
  });
});
