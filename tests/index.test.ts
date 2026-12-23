import { expect, test, vi } from 'vitest';
import '@/index';

const exit = vi.hoisted(() => {
  const exit = vi.fn<() => never>();
  vi.spyOn(process, 'exit').mockImplementation(exit);
  return exit;
});

vi.mock('@/db/migrate', () => ({ runMigrations: vi.fn() }));
vi.mock('@/scheduler', () => ({ scheduleBackup: vi.fn(), startScheduler: vi.fn() }));
vi.mock('@/bot/index', () => ({
  createBot: () => ({ start: () => Promise.reject(new Error('Conflict')) }),
  setCommands: vi.fn(),
}));

test('ends with an error when the bot stops, so that Railway restarts it', async () => {
  await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
});
