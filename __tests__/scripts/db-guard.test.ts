/**
 * @jest-environment node
 */
import {
  ALLOW_REMOTE_FLAG,
  assertCiEnvironment,
  checkTarget,
  resolveConnection,
  type TargetPolicy,
} from '../../scripts/db/guard';

import {
  hostFromConnectionString,
  isLocalConnectionString,
  parseConnectionHost,
} from '@/lib/db-host.mjs';

const LOCAL = 'postgresql://finanzapp:finanzapp_dev@localhost:5432/finanzapp';
const NEON =
  'postgresql://user:pw@ep-example.c-8.us-east-1.aws.neon.tech/db?sslmode=require';
const NEON_POOLER =
  'postgresql://user:pw@ep-example-pooler.c-8.us-east-1.aws.neon.tech/db?sslmode=require';

/** Run checkTarget as if the driver agreed with the URL's host. */
function check(url: string, policy: TargetPolicy, variable = 'POSTGRES_URL') {
  return checkTarget({ url, variable }, hostFromConnectionString(url), policy);
}

describe('parseConnectionHost', () => {
  it.each([
    [LOCAL, 'localhost'],
    ['postgres://u:p@127.0.0.1:5433/db', '127.0.0.1'],
    ['postgresql://u:p@[::1]:5432/db', '[::1]'],
    ['POSTGRESQL://u:p@LOCALHOST/db', 'localhost'],
    [NEON, 'ep-example.c-8.us-east-1.aws.neon.tech'],
  ])('reads the host of %s', (url, host) => {
    expect(parseConnectionHost(url)).toEqual({ host, problem: null });
  });

  it.each([
    `${LOCAL}?host=192.168.1.20`,
    `${LOCAL}?sslmode=disable&host=192.168.1.20`,
    `${LOCAL}?HOST=192.168.1.20`,
    `${LOCAL}?hostaddr=192.168.1.20`,
  ])('rejects a host override parameter in %s', (url) => {
    const result = parseConnectionHost(url);
    expect(result.host).toBeNull();
    expect(result.problem).toMatch(/parameter/);
  });

  it.each([
    'not a url',
    'mysql://u:p@localhost/db',
    'postgresql://u:p@/db',
    'socket:/var/run/postgresql',
  ])('rejects %s', (url) => {
    expect(parseConnectionHost(url).host).toBeNull();
  });

  it('does not mistake a host that merely contains "localhost"', () => {
    expect(
      isLocalConnectionString('postgres://u:p@localhost.evil.example/db'),
    ).toBe(false);
  });
});

describe('resolveConnection', () => {
  const vars = ['POSTGRES_URL_NON_POOLING', 'POSTGRES_URL'];

  it('takes the first set variable and says which one', () => {
    expect(
      resolveConnection(
        { POSTGRES_URL_NON_POOLING: NEON, POSTGRES_URL: LOCAL },
        vars,
      ),
    ).toEqual({ url: NEON, variable: 'POSTGRES_URL_NON_POOLING' });
  });

  it('skips an empty variable', () => {
    expect(
      resolveConnection(
        { POSTGRES_URL_NON_POOLING: '', POSTGRES_URL: LOCAL },
        vars,
      ),
    ).toEqual({ url: LOCAL, variable: 'POSTGRES_URL' });
  });

  it('names every variable it looked for when none is set', () => {
    expect(() => resolveConnection({}, vars)).toThrow(
      /POSTGRES_URL_NON_POOLING or POSTGRES_URL/,
    );
  });
});

describe('checkTarget', () => {
  it('allows a local database by default', () => {
    expect(check(LOCAL, { allowRemote: false })).toBe('localhost');
  });

  it('refuses a remote database and names the host, variable and flag', () => {
    expect(() =>
      check(NEON, { allowRemote: false }, 'POSTGRES_URL_NON_POOLING'),
    ).toThrow(
      /ep-example\.c-8\.us-east-1\.aws\.neon\.tech[\s\S]*POSTGRES_URL_NON_POOLING[\s\S]*--allow-remote/,
    );
  });

  it('allows a remote database only with the explicit opt-in', () => {
    expect(check(NEON, { allowRemote: true })).toBe(
      'ep-example.c-8.us-east-1.aws.neon.tech',
    );
  });

  it('stops when --allow-remote meets a local target, naming the variable', () => {
    expect(() =>
      check(LOCAL, { allowRemote: true }, 'POSTGRES_URL_NON_POOLING'),
    ).toThrow(
      new RegExp(`${ALLOW_REMOTE_FLAG}[\\s\\S]*POSTGRES_URL_NON_POOLING`),
    );
  });

  it('has no override for local-only commands', () => {
    expect(() => check(NEON, { allowRemote: true, localOnly: true })).toThrow(
      /no override/,
    );
  });

  it('refuses a pooled endpoint when asked to', () => {
    expect(() =>
      check(NEON_POOLER, { allowRemote: true, rejectPooler: true }),
    ).toThrow(/pooled/);
    expect(check(NEON_POOLER, { allowRemote: true })).toBe(
      'ep-example-pooler.c-8.us-east-1.aws.neon.tech',
    );
  });

  it('lets read-only commands look at any well-formed target', () => {
    expect(check(NEON, { readOnly: true, allowRemote: false })).toBe(
      'ep-example.c-8.us-east-1.aws.neon.tech',
    );
  });

  describe('the ?host= bypass', () => {
    const bypass = `${LOCAL}?host=192.168.1.20`;

    it.each<[string, TargetPolicy]>([
      ['reset', { allowRemote: false, localOnly: true }],
      ['migrate', { allowRemote: false, rejectPooler: true }],
      ['seed', { allowRemote: false }],
      ['status', { readOnly: true, allowRemote: false }],
    ])('is refused for %s', (_name, policy) => {
      // What the Neon driver resolves for this URL.
      expect(() =>
        checkTarget(
          { url: bypass, variable: 'POSTGRES_URL' },
          '192.168.1.20',
          policy,
        ),
      ).toThrow(/"host" parameter/);
    });
  });

  it('refuses when the driver would connect somewhere else', () => {
    expect(() =>
      checkTarget({ url: LOCAL, variable: 'POSTGRES_URL' }, '192.168.1.20', {
        allowRemote: false,
      }),
    ).toThrow(/driver would connect to "192\.168\.1\.20"/);
    expect(() =>
      checkTarget({ url: LOCAL, variable: 'POSTGRES_URL' }, null, {
        allowRemote: false,
      }),
    ).toThrow(/driver would connect/);
  });
});

describe('assertCiEnvironment', () => {
  it('passes inside GitHub Actions', () => {
    expect(() =>
      assertCiEnvironment({ CI: 'true', GITHUB_ACTIONS: 'true' }),
    ).not.toThrow();
  });

  it.each([
    {},
    { CI: 'true' },
    { GITHUB_ACTIONS: 'true' },
    { CI: '1', GITHUB_ACTIONS: 'true' },
  ])('refuses %p', (env) => {
    expect(() => assertCiEnvironment(env)).toThrow(/GitHub Actions/);
  });
});
