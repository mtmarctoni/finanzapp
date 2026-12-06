/**
 * @jest-environment node
 */
import {
  ALLOW_REMOTE_FLAG,
  assertCiEnvironment,
  checkTarget,
  confirmProductionHost,
  decideProtection,
  matchProtectedHost,
  parseProtectedHosts,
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

describe('parseProtectedHosts', () => {
  it('splits, trims, lower-cases and drops empty entries', () => {
    expect(parseProtectedHosts(' EP-Prod-One , ,ep-two,,  ')).toEqual([
      'ep-prod-one',
      'ep-two',
    ]);
  });

  it.each([undefined, '', '   ', ' , ,'])('is empty for %p', (value) => {
    expect(parseProtectedHosts(value)).toEqual([]);
  });
});

describe('matchProtectedHost', () => {
  const host = 'ep-example.c-8.us-east-1.aws.neon.tech';

  it('matches a substring, ignoring case', () => {
    expect(matchProtectedHost(host, ['ep-example'])).toBe('ep-example');
    expect(matchProtectedHost(host.toUpperCase(), ['aws.neon'])).toBe(
      'aws.neon',
    );
    expect(matchProtectedHost(host, parseProtectedHosts('EP-EXAMPLE'))).toBe(
      'ep-example',
    );
  });

  it('checks every fragment', () => {
    expect(matchProtectedHost(host, ['ep-other', 'c-8.us-east'])).toBe(
      'c-8.us-east',
    );
    expect(matchProtectedHost(host, ['ep-other', 'ep-third'])).toBeNull();
  });

  it('never matches with no fragments', () => {
    expect(matchProtectedHost(host, [])).toBeNull();
    expect(matchProtectedHost(host, parseProtectedHosts(' , '))).toBeNull();
  });
});

describe('decideProtection', () => {
  const host = 'ep-example.c-8.us-east-1.aws.neon.tech';
  const fragments = ['ep-other', 'ep-example'];

  function decide(
    policy: TargetPolicy,
    { interactive = true, list = fragments } = {},
  ) {
    return decideProtection({
      host,
      variable: 'POSTGRES_URL_NON_POOLING',
      fragments: list,
      policy,
      interactive,
    });
  }

  function reason(decision: ReturnType<typeof decideProtection>): string {
    if (decision.action !== 'refuse') throw new Error(decision.action);
    return decision.reason;
  }

  it('refuses --allow-remote alone and names the matched fragment', () => {
    const text = reason(decide({ allowRemote: true }));
    expect(text).toMatch(/matches "ep-example" in PROTECTED_DB_HOSTS/);
    expect(text).toMatch(/--allow-remote alone is not enough/);
    expect(text).toMatch(/--production/);
  });

  it('refuses without any flag', () => {
    expect(reason(decide({ allowRemote: false }))).toMatch(/protected/);
  });

  it('refuses --production without --allow-remote', () => {
    expect(reason(decide({ allowRemote: false, production: true }))).toMatch(
      /--allow-remote alone is not enough/,
    );
  });

  it('refuses both flags when stdin is not a terminal', () => {
    expect(
      reason(
        decide({ allowRemote: true, production: true }, { interactive: false }),
      ),
    ).toMatch(/not a terminal[\s\S]*no flag or variable that skips this/);
  });

  it('asks for confirmation with both flags at a terminal', () => {
    expect(decide({ allowRemote: true, production: true })).toEqual({
      action: 'confirm',
      fragment: 'ep-example',
    });
  });

  it.each(['reset', 'ci-reset'])(
    'never lets %s through, even with both flags at a terminal',
    () => {
      expect(
        reason(
          decide({
            allowRemote: true,
            production: true,
            neverProtected: true,
          }),
        ),
      ).toMatch(/never runs against a protected database/);
    },
  );

  it('allows read-only status on a protected host', () => {
    expect(
      decide({ readOnly: true, allowRemote: false }, { interactive: false }),
    ).toEqual({ action: 'proceed', warning: null });
  });

  it('leaves an unprotected host to checkTarget, without a warning', () => {
    expect(decide({ allowRemote: true }, { list: ['ep-other'] })).toEqual({
      action: 'proceed',
      warning: null,
    });
  });

  it('warns but proceeds when --allow-remote meets an empty list', () => {
    const decision = decide(
      { allowRemote: true, neverProtected: true },
      { interactive: false, list: parseProtectedHosts('  ') },
    );
    expect(decision).toEqual({
      action: 'proceed',
      warning: expect.stringMatching(/no production host is protected/),
    });
  });

  it('does not warn for a local run with an empty list', () => {
    expect(decide({ allowRemote: false }, { list: [] })).toEqual({
      action: 'proceed',
      warning: null,
    });
  });

  it('refuses --production for a host that is not protected', () => {
    expect(
      reason(
        decide({ allowRemote: true, production: true }, { list: ['ep-other'] }),
      ),
    ).toMatch(/matches nothing in PROTECTED_DB_HOSTS/);
  });
});

describe('confirmProductionHost', () => {
  const host = 'ep-example.c-8.us-east-1.aws.neon.tech';

  it('passes when the exact host is typed, and shows it in the question', async () => {
    const ask = jest.fn().mockResolvedValue(host);
    await expect(confirmProductionHost(host, ask)).resolves.toBeUndefined();
    expect(ask).toHaveBeenCalledWith(expect.stringContaining(host));
  });

  it.each([
    '',
    'yes',
    'ep-example',
    host.toUpperCase(),
    ` ${host}`,
    `${host} `,
  ])('refuses the answer %p', async (answer) => {
    await expect(
      confirmProductionHost(host, async () => answer),
    ).rejects.toThrow(/did not match[\s\S]*Nothing was changed/);
  });
});
