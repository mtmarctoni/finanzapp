import { createClient } from '@vercel/postgres';

import { createFinanceEntryTool, getTotalByPeriodTool } from '@/lib/ai/tools';
import { insertEntry } from '@/lib/entries/repo';

jest.mock('ai', () => ({
  tool: <T>(config: T) => config,
}));

jest.mock('@/lib/entries/repo', () => ({ insertEntry: jest.fn() }));

jest.mock('@vercel/postgres', () => {
  const sql = jest.fn();
  return {
    createClient: () => ({
      sql,
      connect: jest.fn().mockResolvedValue(undefined),
      end: jest.fn().mockResolvedValue(undefined),
    }),
  };
});

const getMockedSql = (): jest.Mock =>
  (
    createClient() as unknown as {
      sql: jest.Mock;
    }
  ).sql;

describe('getTotalByPeriodTool', () => {
  it('returns zero totals instead of an error when a category has no rows in range', async () => {
    const mockedSql = getMockedSql();
    mockedSql.mockResolvedValue({
      rows: [{ accion: 'Gasto', total: '50.5', count: '2' }],
    });

    const tool = getTotalByPeriodTool('user-1') as unknown as {
      execute: (input: { from: string; to: string }) => Promise<{
        income: number;
        expense: number;
        investment: number;
        netBalance: number;
        error?: string;
      }>;
    };
    const result = await tool.execute({
      from: '2026-01-01T00:00:00Z',
      to: '2026-01-31T00:00:00Z',
    });

    expect(result.error).toBeUndefined();
    expect(result.income).toBe(0);
    expect(result.expense).toBe(50.5);
    expect(result.investment).toBe(0);
    expect(result.netBalance).toBe(-50.5);
  });
});

describe('createFinanceEntryTool', () => {
  const insertMock = insertEntry as jest.MockedFunction<typeof insertEntry>;
  const INPUT = {
    fecha: '2026-12-26',
    tipo: 'Ocio',
    accion: 'Gasto',
    que: 'Bares',
    plataforma_pago: 'Efectivo',
    cantidad: 8,
  };
  const execute = async (input: typeof INPUT) => {
    const tool = createFinanceEntryTool('user-1') as unknown as {
      execute: (value: typeof INPUT) => Promise<unknown>;
    };
    return await tool.execute(input);
  };

  beforeEach(() => {
    insertMock.mockReset();
  });

  it('saves the entry as the assistant and answers with its id', async () => {
    insertMock.mockResolvedValue('entry-1');

    expect(await execute(INPUT)).toEqual({
      success: true,
      entryId: 'entry-1',
      message: 'Entrada creada: Gasto de 8€ — Bares (Ocio)',
    });
    expect(insertMock).toHaveBeenCalledWith(INPUT, 'user-1', { via: 'chat' });
  });

  it('saves nothing with a date that is not ISO 8601', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation();

    expect(await execute({ ...INPUT, fecha: '26/12/2026' })).toEqual({
      success: false,
      message: 'Error al crear la entrada en la base de datos.',
    });
    expect(insertMock).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
