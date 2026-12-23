import { createServer } from 'node:http';
import * as Sentry from '@sentry/node';
import { createMockBot, createTestDb, registerTeamGroup } from '@tests/helpers';
import { mockDb } from '@tests/setup';
import { Api } from 'grammy';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { getScheduledTasks, startScheduler } from '@/scheduler';
import { sentryOptions } from '@/sentry';
import { startSeason } from '@/services/season';

vi.unmock('@/scheduler');

const TOKEN = '7123456789:AAF-abcdefghijklmnopqrstuvwxyz_12345';
const USER_ID = 5512345678;
const CHAT_ID = -1001234567890;
const TEXT = 'Terve Matti';
const NAME = 'Matti';

const update = {
  update_id: 1,
  message: {
    message_id: 42,
    date: 0,
    text: '/start invite_42',
    entities: [{ type: 'bot_command' as const, offset: 0, length: 6 }],
    chat: { id: CHAT_ID, type: 'supergroup' as const, title: 'Salaseura' },
    from: { id: USER_ID, is_bot: false, first_name: 'Matti', username: 'matti_cs' },
  },
};
const PRIVATE = /matti|terve|salaseura|invite_42|5512345678|1234567890|7123456789|AAF-/i;

const sent: string[] = [];

const sentEvents = async (): Promise<Sentry.ErrorEvent[]> => {
  await Sentry.flush();
  return sent
    .map((envelope) => envelope.split('\n').map((line) => JSON.parse(line)))
    .flatMap(([, item, event]) => (item.type === 'event' ? [event] : []));
};

const sentErrors = async () =>
  (await sentEvents()).flatMap(({ exception }) => exception?.values ?? []);

// Sorted, as events don't leave in the order they were captured.
const sentValues = async () => (await sentErrors()).map(({ value }) => value).sort();

const createFailingBot = (error_code: number, description: string) => {
  const { bot } = createMockBot(CHAT_ID);
  bot.api.config.use(async () => ({ ok: false, error_code, description }));
  return bot;
};

beforeAll(() => {
  vi.useRealTimers();
  Sentry.init({
    ...sentryOptions,
    transport: (options) =>
      Sentry.createTransport(options, async ({ body }) => {
        sent.push(String(body));
        return {};
      }),
  });
});

beforeEach(() => {
  sent.length = 0;
});

test.each([
  [
    `can't parse entities: Unsupported start tag "matti's" at byte offset 9`,
    "can't parse entities: Unsupported start tag [text] at byte offset 9",
  ],
  [
    "inline keyboard button URL 'https://t.me/b?start=invite_42' is invalid",
    'inline keyboard button URL [text] is invalid',
  ],
  [`chat ${CHAT_ID} not found`, 'chat [id] not found'],
])("sends a handler's error without the update or the call: %s", async (description, expected) => {
  const bot = createFailingBot(400, `Bad Request: ${description}`);
  bot.command('start', (ctx) => ctx.reply(TEXT));

  await bot.handleUpdate(update).catch((err) => console.error('Bot error:', err));

  expect(await sentErrors()).toMatchObject([
    {
      type: 'BotError',
      value: `GrammyError in middleware: Call to 'sendMessage' failed! (400: Bad Request: ${expected})`,
      stacktrace: { frames: expect.arrayContaining([expect.objectContaining({ in_app: true })]) },
    },
  ]);
  expect(sent.join()).not.toMatch(PRIVATE);
});

test('files a repeat under the same issue, and another failure under its own', async () => {
  const failures = ['chat not found', 'retry after 5', 'retry after 31'];

  for (const failure of failures) {
    await createFailingBot(400, failure)
      .api.sendMessage(CHAT_ID, TEXT)
      .catch((err) => console.error('Failed:', err));
    await Sentry.flush();
  }

  const [notFound, retry, repeat] = (await sentEvents()).map(({ fingerprint }) => fingerprint);
  expect(retry).not.toEqual(notFound);
  expect(repeat).toEqual(retry);
});

test('sends a network error without the token in its URL', async () => {
  const api = new Api(TOKEN, { apiRoot: 'http://127.0.0.1:1' });

  await api.sendMessage(CHAT_ID, TEXT).catch((err) => {
    console.error(`Failed to send poll DM to user ${USER_ID}:`, err);
    console.error(err.error);
  });

  expect(await sentValues()).toEqual([
    "Network request for 'sendMessage' failed!",
    expect.stringContaining('/bot[token]/sendMessage failed'),
  ]);
  expect(sent.join()).not.toMatch(PRIVATE);
});

test('sends an unreadable reply without the text it quotes', async () => {
  const server = createServer((_, res) =>
    res.end('{"ok":true,"result":{"first_name":Matti,"id":5}}'),
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' ? address?.port : undefined;

  await new Api(TOKEN, { apiRoot: `http://127.0.0.1:${port}` })
    .sendMessage(CHAT_ID, TEXT)
    .catch((err) => console.error('Failed:', err));
  server.close();

  expect(await sentErrors()).toMatchObject([
    {
      value: expect.stringMatching(
        /bot\[token\]\/sendMessage reason: .*\[text\].* is not valid JSON/,
      ),
    },
  ]);
  expect(sent.join()).not.toMatch(/bot7|rst_name/);
});

test.each([
  `chat at ${CHAT_ID} failed`,
  `what https://api.telegram.org/bot${TOKEN}/sendMessage`,
  `at "${NAME}" is bad`,
  `    at "${NAME}" is bad`,
  `    at ${NAME} (${USER_ID})`,
])("leaves a message's second line out of the calls: %s", async (line) => {
  const [plain, ...split] = ['Refused', `Refused\n${line}`].map(
    (message) => new Error('Failed', { cause: new Error(message) }),
  );
  console.error(plain);
  const expected = (await sentErrors()).map(({ stacktrace }) => stacktrace);
  sent.length = 0;

  console.error(...split);

  expect((await sentErrors()).map(({ stacktrace }) => stacktrace)).toEqual(expected);
});

test("keeps an error's real calls as they are, after a message that holds a whole stack", async () => {
  const calls = `
    at node:internal/deps/undici/undici:15503:13
    at Array.map (<anonymous>)
    at async Promise.all (index 0)
    at new Foo (file:///app/src/foo.ts:1:2)
    at async Foo.bar [as baz] (/app/node_modules/.pnpm/a@1.0.0/node_modules/a/b.js:100000:7)`;
  const stack = `Error: Refused${'\n    at old (/app/src/old.ts:1:1)'.repeat(60)}${calls}`;

  console.error(Object.assign(new Error('Refused'), { stack }));

  const [error] = await sentErrors();
  expect(error.stacktrace?.frames).toHaveLength(50);
  expect(error.stacktrace?.frames?.slice(0, 5)).toEqual(Sentry.defaultStackParser(calls, 1));
});

test('sends neither a player who blocked the bot nor a line without an error', async () => {
  const bot = createFailingBot(403, 'Forbidden: bot was blocked by the user');

  await bot.api.sendMessage(USER_ID, TEXT).catch((err) => console.error('Failed:', err));
  console.error('  ✗ 003_match_day_reminder_mode');

  expect(await sentErrors()).toEqual([]);
});

test('sends a repeated failure of a scheduled task once, until the task works again', async () => {
  mockDb.db = await createTestDb();
  await registerTeamGroup(mockDb.db, CHAT_ID);
  await startSeason(mockDb.db, 'Test Season');
  const { bot } = createMockBot(CHAT_ID);
  await startScheduler(bot);
  const weeklyPoll = getScheduledTasks().find(({ name }) => name === 'weekly-poll')?.task;
  const send = vi.spyOn(bot.api, 'sendMessage');

  for (const failure of ['down for 5 s', 'down for 31 s', 'kicked', 'down for 7 s']) {
    send.mockRejectedValueOnce(new Error(failure));
    await weeklyPoll?.execute();
  }
  expect(await sentValues()).toEqual(['down for 5 s', 'kicked']);

  await weeklyPoll?.execute();
  send.mockRejectedValueOnce(new Error('kicked'));
  await weeklyPoll?.execute();
  expect(await sentValues()).toEqual(['down for 5 s', 'kicked', 'kicked']);
});
