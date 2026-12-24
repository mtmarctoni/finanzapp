import { APICallError, RetryError, type LanguageModelMiddleware } from 'ai';

/**
 * Groq's free plan has limits per minute and per day, for the whole account.
 * The app waits out the first. It cannot wait out the second: room for one
 * more image takes up to half an hour to come back, so it says when instead.
 */
export interface DailyLimit {
  /** When the refused request fits again; `null` when Groq did not say. */
  retryAt: Date | null;
}

/** Every limit is refused with the same status; only the text names it. */
function isDailyLimit(error: unknown): error is APICallError {
  return (
    APICallError.isInstance(error) &&
    error.statusCode === 429 &&
    error.message.includes('per day')
  );
}

function waitMs(error: APICallError): number | null {
  const seconds = Number(error.responseHeaders?.['retry-after']);
  return seconds > 0 ? seconds * 1000 : null;
}

/** The limit per day that made a call fail, or `undefined` for anything else. */
export function readDailyLimit(error: unknown): DailyLimit | undefined {
  // After a retry the SDK wraps the last error in one of its own.
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  if (!isDailyLimit(cause)) return undefined;
  const wait = waitMs(cause);
  return { retryAt: wait === null ? null : new Date(Date.now() + wait) };
}

/** The image model has 50 s; this leaves time to read after the wait. */
const LONGEST_WAIT_MS = 45_000;

/**
 * Makes a refusal by the limit per day final, unless the wait is short. The
 * SDK waits as long as Groq asks only below a minute. For longer it asks
 * again after 2, 4 and 8 seconds, which is of no use here.
 */
export const stopAtDailyLimit: LanguageModelMiddleware = {
  specificationVersion: 'v3',
  wrapGenerate: async ({ doGenerate }) => {
    try {
      return await doGenerate();
    } catch (error) {
      if (
        isDailyLimit(error) &&
        (waitMs(error) ?? Infinity) > LONGEST_WAIT_MS
      ) {
        throw Object.assign(error, { isRetryable: false });
      }
      throw error;
    }
  },
};
