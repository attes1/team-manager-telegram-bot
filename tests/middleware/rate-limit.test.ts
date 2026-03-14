import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { BotContext } from '@/bot/context';
import { publicRateLimit } from '@/bot/middleware/rate-limit';

const createMockContext = (overrides: Partial<BotContext> = {}): BotContext =>
  ({
    message: { text: '/help' },
    chat: { id: -100123, type: 'supergroup' },
    isInPublicGroup: true,
    isAdmin: false,
    config: {
      publicRateLimitSeconds: 300,
    },
    ...overrides,
  }) as unknown as BotContext;

describe('publicRateLimit', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-01-08T12:00:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('allows first command in public group', async () => {
    const ctx = createMockContext({
      chat: { id: -200001, type: 'supergroup' } as BotContext['chat'],
    });
    const next = vi.fn();

    await publicRateLimit(ctx, next);
    expect(next).toHaveBeenCalled();
  });

  test('blocks rapid second command in same chat', async () => {
    const chatId = -200002;
    const ctx = createMockContext({
      chat: { id: chatId, type: 'supergroup' } as BotContext['chat'],
    });
    const next = vi.fn();

    await publicRateLimit(ctx, next);
    expect(next).toHaveBeenCalledTimes(1);

    next.mockClear();
    await publicRateLimit(ctx, next);
    expect(next).not.toHaveBeenCalled();
  });

  test('allows command after cooldown expires', async () => {
    const chatId = -200003;
    const ctx = createMockContext({
      chat: { id: chatId, type: 'supergroup' } as BotContext['chat'],
    });
    const next = vi.fn();

    await publicRateLimit(ctx, next);
    expect(next).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(300_000);
    next.mockClear();
    await publicRateLimit(ctx, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  test('skips non-command messages', async () => {
    const ctx = createMockContext({
      message: { text: 'hello' } as BotContext['message'],
    });
    const next = vi.fn();

    await publicRateLimit(ctx, next);
    expect(next).toHaveBeenCalled();
  });

  test('skips non-public groups', async () => {
    const ctx = createMockContext({ isInPublicGroup: false });
    const next = vi.fn();

    await publicRateLimit(ctx, next);
    expect(next).toHaveBeenCalled();
  });

  test('skips for admins', async () => {
    const chatId = -200004;
    const ctx = createMockContext({
      chat: { id: chatId, type: 'supergroup' } as BotContext['chat'],
      isAdmin: true,
    });
    const next = vi.fn();

    await publicRateLimit(ctx, next);
    await publicRateLimit(ctx, next);
    expect(next).toHaveBeenCalledTimes(2);
  });

  test('skips when rate limit is 0 (disabled)', async () => {
    const chatId = -200005;
    const ctx = createMockContext({
      chat: { id: chatId, type: 'supergroup' } as BotContext['chat'],
      config: { publicRateLimitSeconds: 0 } as BotContext['config'],
    });
    const next = vi.fn();

    await publicRateLimit(ctx, next);
    await publicRateLimit(ctx, next);
    expect(next).toHaveBeenCalledTimes(2);
  });

  test('tracks per-chat independently', async () => {
    const ctx1 = createMockContext({
      chat: { id: -200006, type: 'supergroup' } as BotContext['chat'],
    });
    const ctx2 = createMockContext({
      chat: { id: -200007, type: 'supergroup' } as BotContext['chat'],
    });
    const next = vi.fn();

    await publicRateLimit(ctx1, next);
    expect(next).toHaveBeenCalledTimes(1);

    next.mockClear();
    await publicRateLimit(ctx2, next);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
