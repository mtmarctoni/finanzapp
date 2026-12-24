/** @jest-environment node */

/**
 * The real SDK and the real Groq provider. Only `fetch` is faked, so nothing
 * here reaches Groq or uses up its quota.
 */

jest.mock('@/lib/logger', () => ({ logger: { info: jest.fn() } }));

const NOW = new Date('2026-12-24T16:01:00Z');

// Groq's own wording. The first is the refusal of 24 December 2026.
const TOKENS_PER_DAY =
  'tokens per day (TPD): Limit 200000, Used 198951, Requested 3730. Please try again in 19m18.192s.';
const REQUESTS_PER_DAY =
  'requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24s.';
const TOKENS_PER_MINUTE =
  'tokens per minute (TPM): Limit 8000, Used 6500, Requested 3730. Please try again in 16.725s.';

const fetchMock = jest.fn<Promise<Response>, []>();
const realFetch = globalThis.fetch;
const realKey = process.env.GROQ_API_KEY;

/** `retryAfter` is the header, in whole seconds as Groq sends it. */
function refused(limit: string, retryAfter?: number): Response {
  return Response.json(
    {
      error: {
        message: `Rate limit reached for model \`qwen/qwen3.8-27b\` in organization \`org_test\` service tier \`on_demand\` on ${limit}`,
        type: 'tokens',
        code: 'rate_limit_exceeded',
      },
    },
    {
      status: 429,
      headers:
        retryAfter === undefined ? {} : { 'retry-after': String(retryAfter) },
    },
  );
}

function answered(): Response {
  return Response.json({
    choices: [
      { index: 0, message: { content: 'leído' }, finish_reason: 'stop' },
    ],
  });
}

/** One read by the image model, with the retries `readPaymentImage` asks for. */
async function read() {
  const { generateText } = await import('ai');
  const { raceFreeProviders } = await import('@/lib/ai/fallback');
  const race = raceFreeProviders(
    async (model) => {
      const { text } = await generateText({
        model,
        prompt: 'x',
        maxRetries: 3,
      });
      return { result: text };
    },
    { endpoint: 'test', visionOnly: true },
  );
  // A minute, second by second, so that every wait passes at once.
  for (let second = 0; second < 60; second += 1) {
    await jest.advanceTimersByTimeAsync(1000);
  }
  return await race;
}

beforeAll(() => {
  process.env.GROQ_API_KEY = 'test-key';
  globalThis.fetch = fetchMock;
});

afterAll(() => {
  globalThis.fetch = realFetch;
  if (realKey === undefined) delete process.env.GROQ_API_KEY;
  else process.env.GROQ_API_KEY = realKey;
});

beforeEach(() => {
  fetchMock.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.useFakeTimers({
    now: NOW,
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("Groq's limit per day", () => {
  it.each([
    ['tokens', TOKENS_PER_DAY, 1159, '2026-12-24T16:20:19Z'],
    ['requests', REQUESTS_PER_DAY, 864, '2026-12-24T16:15:24Z'],
    [
      'a wait as long as the model has',
      TOKENS_PER_DAY,
      50,
      '2026-12-24T16:01:50Z',
    ],
  ])(
    'asks once and says when there is room again, for %s',
    async (_label, limit, seconds, retryAt) => {
      fetchMock.mockImplementation(async () => refused(limit, seconds));

      const result = await read();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({
        success: false,
        dailyLimit: { retryAt: new Date(retryAt) },
      });
      // The log keeps Groq's own words.
      expect(!result.success && result.attempts[0]).toContain(limit);
    },
  );

  it('asks once and gives no time when Groq does not say how long to wait', async () => {
    fetchMock.mockImplementation(async () => refused(TOKENS_PER_DAY));

    const result = await read();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      success: false,
      dailyLimit: { retryAt: null },
    });
  });

  it('waits when there is room again within seconds', async () => {
    fetchMock
      .mockImplementationOnce(async () => refused(TOKENS_PER_DAY, 29))
      .mockImplementationOnce(async () => answered());

    const result = await read();

    expect(result).toMatchObject({ success: true, result: 'leído' });
  });

  it('is still named when the limit per minute was hit first', async () => {
    fetchMock
      .mockImplementationOnce(async () => refused(TOKENS_PER_MINUTE, 17))
      .mockImplementationOnce(async () => refused(TOKENS_PER_DAY, 1159));

    const result = await read();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({
      success: false,
      // 17 seconds of waiting, then 1159 from the second refusal on.
      dailyLimit: { retryAt: new Date('2026-12-24T16:20:36Z') },
    });
  });
});

describe('every other refusal', () => {
  it('waits and asks again over the limit per minute', async () => {
    fetchMock
      .mockImplementationOnce(async () => refused(TOKENS_PER_MINUTE, 17))
      .mockImplementationOnce(async () => refused(TOKENS_PER_MINUTE, 7))
      .mockImplementationOnce(async () => answered());

    const result = await read();

    expect(result).toMatchObject({ success: true, result: 'leído' });
  });

  it.each([
    [
      'the limit per minute',
      async () => refused(TOKENS_PER_MINUTE, 3),
      'tokens per minute',
    ],
    [
      'an error of Groq',
      async () =>
        Response.json(
          { error: { message: 'Internal error', type: 'server_error' } },
          { status: 500 },
        ),
      'Internal error',
    ],
  ])(
    'gives up after three retries for %s, and names no limit per day',
    async (_what, answer, words) => {
      fetchMock.mockImplementation(answer);

      const result = await read();

      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(result.success).toBe(false);
      expect(result).not.toHaveProperty('dailyLimit', expect.anything());
      expect(!result.success && result.attempts[0]).toContain(words);
    },
  );
});
