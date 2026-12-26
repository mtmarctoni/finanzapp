import { logger } from '@/lib/logger';

describe('logger', () => {
  const value = 'a\nb\r\nc\u0085d\u2028e\u2029f';

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['debug', 'log'],
    ['info', 'log'],
    ['warn', 'warn'],
    ['error', 'error'],
  ] as const)(
    '%s keeps a value with line breaks on one line',
    (level, method) => {
      const write = jest.spyOn(console, method).mockImplementation(() => {});

      logger[level](value, { value }, new Error(value));

      const escaped = expect.stringContaining(
        'a\\nb\\r\\nc\\u0085d\\u2028e\\u2029f',
      );
      // The last three, because debug writes its label first.
      const values = write.mock.calls[0].slice(-3);
      expect(values).toEqual([escaped, escaped, escaped]);
      expect(values.join(' ')).not.toMatch(/[\n\r\u0085\u2028\u2029]/);
    },
  );
});
