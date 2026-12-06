/**
 * @jest-environment node
 */
import { neonConfig } from '@neondatabase/serverless';

import { configureLocalDatabase } from '@/lib/db-local';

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
});
