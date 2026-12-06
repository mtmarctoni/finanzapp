/**
 * @jest-environment node
 */
import { resolveTarget } from '../../scripts/db/target';

describe('resolveTarget', () => {
  const saved = { ...process.env };
  let log: jest.SpyInstance;

  beforeEach(() => {
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env = { ...saved };
    jest.restoreAllMocks();
  });

  it('refuses the ?host= bypass before anything connects', async () => {
    process.env.POSTGRES_URL =
      'postgresql://finanzapp:finanzapp_dev@localhost:55432/empty?host=192.168.1.20';
    await expect(
      resolveTarget(['POSTGRES_URL'], { allowRemote: false }),
    ).rejects.toThrow(/"host" parameter/);
  });

  it('accepts a plain local URL and names the variable it used', async () => {
    delete process.env.POSTGRES_URL_NON_POOLING;
    delete process.env.PROTECTED_DB_HOSTS;
    process.env.POSTGRES_URL =
      'postgresql://finanzapp:finanzapp_dev@localhost:5432/finanzapp';
    await expect(
      resolveTarget(['POSTGRES_URL_NON_POOLING', 'POSTGRES_URL'], {
        allowRemote: false,
      }),
    ).resolves.toMatchObject({ host: 'localhost', variable: 'POSTGRES_URL' });
    expect(log).toHaveBeenCalledWith('Target: localhost (from POSTGRES_URL)');
  });

  it('refuses a protected target from the environment before connecting', async () => {
    process.env.POSTGRES_URL =
      'postgresql://finanzapp:finanzapp_dev@localhost:5432/finanzapp';
    process.env.PROTECTED_DB_HOSTS = 'LOCALH';
    await expect(
      resolveTarget(['POSTGRES_URL'], { allowRemote: false }),
    ).rejects.toThrow(/matches "localh" in PROTECTED_DB_HOSTS/);
    expect(log).not.toHaveBeenCalled();
  });
});
