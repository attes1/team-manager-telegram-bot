import type { NextFunction } from 'grammy';
import type { BotContext } from '@/bot/context';

const lastCommandTimestamps = new Map<number, number>();

export const publicRateLimit = async (ctx: BotContext, next: NextFunction) => {
  const isCommand = ctx.message?.text?.startsWith('/');
  if (!isCommand) {
    return next();
  }

  if (!ctx.isInPublicGroup || ctx.isAdmin || !ctx.config) {
    return next();
  }

  const limitSeconds = ctx.config.publicRateLimitSeconds;
  if (limitSeconds === 0) {
    return next();
  }

  const chatId = ctx.chat?.id;
  if (!chatId) {
    return next();
  }

  const now = Date.now();
  const lastTimestamp = lastCommandTimestamps.get(chatId);

  if (lastTimestamp && now - lastTimestamp < limitSeconds * 1000) {
    return;
  }

  lastCommandTimestamps.set(chatId, now);
  return next();
};
