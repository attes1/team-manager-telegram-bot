import * as Sentry from '@sentry/node';

// The other defaults record requests, log lines and sessions. Without OnUnhandledRejection, Node
// still raises a rejection as an uncaught exception, and exits.
const kept = ['EventFilters', 'LinkedErrors', 'OnUncaughtException', 'ContextLines', 'Context'];

// Telegram's description quotes what it couldn't use, such as a player's name or an invite link.
// A failed request's reason quotes the reply, and its URL holds the bot token.
const scrub = (text: string) =>
  text
    .replace(/(?<=(?:\(\d{3}|reason):.*?\s)["'].*["']/s, '[text]')
    .replaceAll(/\d+:[\w-]{30,}/g, '[token]')
    .replaceAll(/-?\d{5,}/g, '[id]');

// A stack repeats its error's message, and Sentry takes any line of it that holds "at " for a call.
// So only what looks like a call and its position is passed on, 50 at most, and the real ones come
// last. Sentry skips the first line.
const CALL = /^ {4}(at [^"']+?)((?::\d{1,6}:\d{1,6}|<anonymous>|index \d+)\)?)$/;
const parseCalls: typeof Sentry.defaultStackParser = (stack, ...rest) => {
  const calls = stack.split('\n').flatMap((line) => {
    const [, call, position] = line.match(CALL) ?? [];
    return call ? [`${scrub(call)}${position}`] : [];
  });
  return Sentry.defaultStackParser(['', ...calls.slice(-50)].join('\n'), ...rest);
};

// Reads process.env itself, so that Sentry is up before env.ts can reject a variable.
export const sentryOptions: Sentry.NodeOptions = {
  dsn: 'https://a5bb9eeac4356260e9ceecfc5421b264@o4512647186612224.ingest.de.sentry.io/4512647195459664',
  environment: process.env.SENTRY_ENVIRONMENT,
  release: process.env.RAILWAY_GIT_COMMIT_SHA,
  stackParser: parseCalls,
  // Expected: poll.ts then stops writing to that player.
  ignoreErrors: ['bot was blocked by the user'],
  // Rewrites libraries as they load, for tracing.
  enableRuntimeChannelInjection: false,
  integrations: (defaults) => [
    ...defaults.filter(({ name }) => kept.includes(name)),
    Sentry.captureConsoleIntegration({ levels: ['error'] }),
  ],
  beforeSend: (event) => {
    // A console.error without an error, such as a failed migration's name, arrives as a message.
    if (event.message) {
      return null;
    }
    const values = (event.exception?.values ?? []).map((exception) => ({
      ...exception,
      value: scrub(exception.value ?? ''),
    }));
    return {
      ...event,
      // What console.error was given, such as grammY's context.
      extra: undefined,
      exception: { values },
      // A failed API call's stack often holds only grammY's frames, the same for every command.
      fingerprint: ['{{ default }}', ...values.map(({ value }) => value.replaceAll(/\d+/g, ''))],
    };
  },
};

if (sentryOptions.environment) {
  Sentry.init(sentryOptions);
}
