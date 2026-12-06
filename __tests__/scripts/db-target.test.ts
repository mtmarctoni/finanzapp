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

  it('refuses the ?host= bypass before anything connects', () => {
    process.env.POSTGRES_URL =
      'postgresql://finanzapp:finanzapp_dev@localhost:55432/empty?host=192.168.1.20';
    expect(() =>
      resolveTarget(['POSTGRES_URL'], { allowRemote: false }),
    ).toThrow(/"host" parameter/);
  });

  it('accepts a plain local URL and names the variable it used', () => {
    delete process.env.POSTGRES_URL_NON_POOLING;
    process.env.POSTGRES_URL =
      'postgresql://finanzapp:finanzapp_dev@localhost:5432/finanzapp';
    expect(
      resolveTarget(['POSTGRES_URL_NON_POOLING', 'POSTGRES_URL'], {
        allowRemote: false,
      }),
    ).toMatchObject({ host: 'localhost', variable: 'POSTGRES_URL' });
    expect(log).toHaveBeenCalledWith('Target: localhost (from POSTGRES_URL)');
  });
});
