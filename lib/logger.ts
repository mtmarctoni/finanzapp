/* eslint-disable no-console -- Single sanctioned place for raw console access */
type LogLevel = 'debug' | 'info' | 'warn' | 'error';

// The last replace finds nothing to delete. CodeQL needs it to see that no line
// break gets through, and it can't read the pattern with a `+` at the end.
function sanitizeLogString(value: string): string {
  return value
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
    .replace(
      // oxlint-disable-next-line no-control-regex -- stripping control characters is the point
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g,
      (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
    )
    .replace(/[\r\n\u2028\u2029]/g, '');
}

function toSafeLogString(arg: unknown): string {
  if (typeof arg === 'string') {
    return sanitizeLogString(arg);
  }

  if (
    typeof arg === 'number' ||
    typeof arg === 'boolean' ||
    typeof arg === 'bigint' ||
    typeof arg === 'symbol'
  ) {
    return sanitizeLogString(String(arg));
  }

  if (arg instanceof Error) {
    return sanitizeLogString(
      JSON.stringify({
        name: arg.name,
        message: arg.message,
        stack: arg.stack,
      }),
    );
  }

  if (arg && typeof arg === 'object') {
    try {
      return sanitizeLogString(JSON.stringify(arg));
    } catch {
      // JSON.stringify throws on cycles and BigInt values.
      return '[unserializable object]';
    }
  }

  return sanitizeLogString(String(arg));
}

function write(level: LogLevel, ...args: unknown[]): void {
  const sanitizedArgs = args.map(toSafeLogString);

  if (level === 'warn') {
    console.warn(...sanitizedArgs);
    return;
  }
  if (level === 'error') {
    console.error(...sanitizedArgs);
    return;
  }
  const prefix = level === 'debug' ? '[debug]' : undefined;
  if (prefix) {
    console.log(prefix, ...sanitizedArgs);
    return;
  }
  console.log(...sanitizedArgs);
}

export const logger = {
  debug: (...args: unknown[]) => write('debug', ...args),
  info: (...args: unknown[]) => write('info', ...args),
  warn: (...args: unknown[]) => write('warn', ...args),
  error: (...args: unknown[]) => write('error', ...args),
};
