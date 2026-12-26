/**
 * @jest-environment node
 */
import { neonConfig } from '@neondatabase/serverless';

import { isLocalConnectionString } from '@/lib/db-host.mjs';
import { configureLocalDatabase, requireLocalDatabase } from '@/lib/db-local';

import { describeDb } from '../integration/real-database';

const LOCAL = 'postgresql://finanzapp:finanzapp_dev@localhost:5432/finanzapp';
const REMOTE = 'postgresql://u:p@ep-x.c-8.us-east-1.aws.neon.tech/db';

describe('isLocalConnectionString', () => {
  it.each([
    LOCAL,
    'postgres://u:p@127.0.0.1:5433/db',
    'postgresql://u:p@[::1]:5432/db',
    'POSTGRESQL://u:p@LOCALHOST/db',
    `${LOCAL}?sslmode=disable`,
  ])('says yes to %s', (address) => {
    expect(isLocalConnectionString(address)).toBe(true);
  });

  it.each([
    REMOTE,
    'postgresql://u:p@localhost.example.com/db',
    'postgresql://localhost:p@example.com/db',
    // The driver would connect to the host in the parameter.
    `${LOCAL}?host=192.168.1.20`,
    `${LOCAL}?sslmode=disable&HOST=192.168.1.20`,
    `${LOCAL}?hostaddr=192.168.1.20`,
    'mysql://u:p@localhost/db',
    'postgresql://u:p@/db',
    'not an address',
    '',
  ])('says no to %s', (address) => {
    expect(isLocalConnectionString(address)).toBe(false);
  });
});

describe('configureLocalDatabase', () => {
  const defaults = {
    wsProxy: neonConfig.wsProxy,
    useSecureWebSocket: neonConfig.useSecureWebSocket,
    fetchEndpoint: neonConfig.fetchEndpoint,
    pipelineTLS: neonConfig.pipelineTLS,
    pipelineConnect: neonConfig.pipelineConnect,
  };

  afterEach(() => {
    neonConfig.wsProxy = defaults.wsProxy;
    neonConfig.useSecureWebSocket = defaults.useSecureWebSocket;
    neonConfig.fetchEndpoint = defaults.fetchEndpoint;
    neonConfig.pipelineTLS = defaults.pipelineTLS;
    neonConfig.pipelineConnect = defaults.pipelineConnect;
  });

  it('leaves the driver untouched for a Neon connection string', () => {
    expect(
      configureLocalDatabase(
        'postgresql://u:p@ep-x-pooler.c-8.us-east-1.aws.neon.tech/db?sslmode=require',
      ),
    ).toBe(false);
    expect(neonConfig.wsProxy).toBe(defaults.wsProxy);
    expect(neonConfig.useSecureWebSocket).toBe(defaults.useSecureWebSocket);
    expect(neonConfig.fetchEndpoint).toBe(defaults.fetchEndpoint);
  });

  it('leaves the driver untouched when no connection string is set', () => {
    // An explicit undefined would fall back to POSTGRES_URL, which jest.setup
    // points at localhost, so pass an empty string.
    expect(configureLocalDatabase('')).toBe(false);
    expect(neonConfig.wsProxy).toBe(defaults.wsProxy);
  });

  it('routes a localhost connection through the local proxy', () => {
    expect(
      configureLocalDatabase(
        'postgresql://finanzapp:finanzapp_dev@localhost:5432/finanzapp',
        '4545',
      ),
    ).toBe(true);
    expect(neonConfig.useSecureWebSocket).toBe(false);
    const wsProxy = neonConfig.wsProxy as (
      host: string,
      port: number,
    ) => string;
    const fetchEndpoint = neonConfig.fetchEndpoint as (
      host: string,
      port: number,
    ) => string;
    expect(wsProxy('localhost', 5432)).toBe('localhost:4545/v2');
    expect(fetchEndpoint('localhost', 5432)).toBe('http://localhost:4545/sql');
  });

  it('is required by scripts that write rows, for both addresses', () => {
    const saved = { ...process.env };
    try {
      process.env.POSTGRES_URL = LOCAL;
      process.env.POSTGRES_URL_NON_POOLING = LOCAL;
      expect(requireLocalDatabase).not.toThrow();
      process.env.POSTGRES_URL_NON_POOLING = REMOTE;
      expect(requireLocalDatabase).toThrow(/^POSTGRES_URL_NON_POOLING is not/);
      process.env.POSTGRES_URL = REMOTE;
      expect(requireLocalDatabase).toThrow(/^POSTGRES_URL is not/);
      delete process.env.POSTGRES_URL;
      expect(requireLocalDatabase).toThrow(/^POSTGRES_URL is not/);
    } finally {
      process.env = saved;
    }
  });
});

describe('describeDb', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  // Jest runs afterAll also when beforeAll fails, and that step would connect.
  it('refuses a remote database before Jest starts any step', () => {
    Object.assign(process.env, {
      DB_TEST: '1',
      POSTGRES_URL: REMOTE,
      POSTGRES_URL_NON_POOLING: REMOTE,
    });
    expect(() => {
      describeDb('never', [], () => undefined);
    }).toThrow(/^POSTGRES_URL is not the database on this computer/);
  });
});
