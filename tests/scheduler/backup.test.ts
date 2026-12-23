import { createMockBot, createTestDb } from '@tests/helpers';
import { mockDb } from '@tests/setup';
import { beforeEach, expect, test, vi } from 'vitest';
import { refreshScheduler, scheduleBackup, startScheduler } from '@/scheduler';

vi.unmock('@/scheduler');

const startBeforeTwo = async (endpoint: string) => {
  vi.stubEnv('BACKUP_ENDPOINT', endpoint);
  vi.stubEnv('BACKUP_BUCKET', 'backups');
  vi.stubEnv('BACKUP_REGION', 'auto');
  vi.stubEnv('BACKUP_ACCESS_KEY_ID', 'key-id');
  vi.stubEnv('BACKUP_SECRET_ACCESS_KEY', 'secret');
  mockDb.db = await createTestDb(mockDb.sqlite);
  const backup = scheduleBackup();
  await startScheduler(createMockBot(1).bot);
  return backup;
};

beforeEach(() => {
  // Not setImmediate, which SQLite waits on between the pages it copies
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date('2025-01-08T01:59:00Z'));
});

test('backs the database up once a night at 02:00 UTC, also after the scheduler is refreshed', async () => {
  const uploads: string[] = [];
  vi.stubGlobal('fetch', async ({ url }: Request) => {
    uploads.push(url);
    return new Response();
  });
  await startBeforeTwo('https://storage.test');
  await refreshScheduler();
  await refreshScheduler();

  await vi.advanceTimersByTimeAsync(59_000);
  expect(uploads).toEqual([]);

  await vi.advanceTimersByTimeAsync(2_000);
  await vi.waitFor(() => expect(uploads).toHaveLength(1));
  await vi.advanceTimersByTimeAsync(23 * 3_600_000);
  expect(uploads).toEqual([
    expect.stringMatching(/^https:\/\/backups\.storage\.test\/db\/2025-01-08T02-00-/),
  ]);
});

test('leaves nothing to wait for once it is stopped', async () => {
  const backup = await startBeforeTwo('https://storage.test');
  expect(vi.getTimerCount()).toBe(1);

  backup?.task.stop();
  expect(vi.getTimerCount()).toBe(0);
});

test.each([
  'no-scheme.test',
  '',
])('starts with the endpoint "%s", and fails that night', async (endpoint) => {
  const logged = vi.spyOn(console, 'error').mockReturnValue();
  await startBeforeTwo(endpoint);

  await vi.advanceTimersByTimeAsync(61_000);
  expect(logged.mock.calls).toEqual([['Scheduler error [backup]:', expect.any(Error)]]);
  logged.mockRestore();
});
