/**
 * @jest-environment node
 */
/**
 * Crypto on a real Postgres (see real-database.ts). Every field goes in and
 * comes back. So CI notices a migration that takes a column away while the app
 * still uses it.
 */
import { randomUUID } from 'node:crypto';

import { aggregateHoldings, listUserSymbols } from '@/lib/crypto/holdings';
import { getPricesForSymbols } from '@/lib/crypto/prices';
import {
  deleteTransactionById,
  duplicateTransactionById,
  findTransactionById,
  insertTransaction,
  listTransactions,
  updateTransactionById,
} from '@/lib/crypto/transactions';
import {
  insertWallet,
  listUsedWallets,
  listWallets,
} from '@/lib/crypto/wallets';
import { withClient } from '@/lib/db';
import type { CryptoTransactionFormData } from '@/types/finance';

import { describeDb } from './real-database';

jest.setTimeout(20_000);

const USER = `crypto-it-${randomUUID()}`;
const ENTRY = randomUUID();
const SYMBOL = 'CRYPTOIT';

const EXCHANGE = {
  recordId: ENTRY,
  transactionType: 'exchange',
  cryptoSymbol: 'BTC',
  amount: 0.5,
  priceAtTransaction: 60_000,
  toCryptoSymbol: 'ETH',
  toAmount: 9.25,
  fromWallet: 'Casa',
  toWallet: 'Banco',
  fee: 0.25,
  feeCrypto: 'BTC',
  notes: 'prueba',
  transactionDate: '2026-12-20T12:00:00.000Z',
  externalTxId: 'no-real-id',
} satisfies CryptoTransactionFormData;

const run = async (text: string, values: unknown[]) =>
  await withClient(async (client) => await client.query(text, values));

describeDb('crypto', [USER], () => {
  beforeAll(async () => {
    await run(
      `INSERT INTO finance_entries (id, fecha, tipo, accion, que, plataforma_pago, cantidad, user_id)
       VALUES ($1, now(), 'Cripto D', 'Inversión', 'BTC', 'Tarjeta', 1, $2)`,
      [ENTRY, USER],
    );
  });

  afterEach(async () => {
    await run('DELETE FROM crypto_transactions WHERE user_id = $1', [USER]);
    await run('DELETE FROM crypto_wallets WHERE user_id = $1', [USER]);
    await run('DELETE FROM crypto_prices WHERE symbol = $1', [SYMBOL]);
  });

  afterAll(async () => {
    await run('DELETE FROM finance_entries WHERE user_id = $1', [USER]);
  });

  it('keeps every field of a transaction', async () => {
    const saved = await insertTransaction(EXCHANGE, USER);
    expect(saved).toMatchObject({ ...EXCHANGE, userId: USER });
    expect(await findTransactionById(saved.id, USER)).toEqual(saved);
    const listed = await listTransactions({ page: 1, itemsPerPage: 10 }, USER);
    expect(listed).toEqual({ transactions: [saved], total: 1, totalPages: 1 });

    expect(await duplicateTransactionById(saved.id, USER)).toMatchObject(
      EXCHANGE,
    );
    const change = { amount: 0.25, notes: 'otra' };
    expect(await updateTransactionById(saved.id, change, USER)).toMatchObject({
      ...EXCHANGE,
      ...change,
    });
    expect(await deleteTransactionById(saved.id, USER)).toBe(true);
    expect(await findTransactionById(saved.id, USER)).toBeNull();
  });

  it('keeps every field of a wallet, and knows the names in use', async () => {
    const wallet = {
      name: 'Casa',
      walletType: 'hardware',
      address: 'no-real-address',
      notes: 'prueba',
    };
    const saved = await insertWallet(wallet, USER);
    expect(saved).toMatchObject({ ...wallet, userId: USER, active: true });
    expect(await listWallets(USER)).toEqual([saved]);

    await insertTransaction(EXCHANGE, USER);
    expect(await listUsedWallets(USER)).toEqual(['Banco', 'Casa']);
  });

  it('adds up what is left', async () => {
    await insertTransaction(
      {
        ...EXCHANGE,
        transactionType: 'deposit',
        amount: 2,
        priceAtTransaction: 100,
        fee: 0,
      },
      USER,
    );
    await insertTransaction(EXCHANGE, USER);
    expect(await aggregateHoldings(USER)).toEqual([
      {
        symbol: 'BTC',
        totalAmount: 1.25,
        totalInvested: 200,
        averagePrice: 160,
      },
    ]);
    expect(await listUserSymbols(USER)).toEqual(['BTC', 'ETH']);
  });

  it('reads a price that it knows', async () => {
    await run(
      'INSERT INTO crypto_prices (symbol, price_eur) VALUES ($1, 1.5)',
      [SYMBOL],
    );
    expect(await getPricesForSymbols([SYMBOL])).toMatchObject([
      { symbol: SYMBOL, priceEur: 1.5, stale: false, priceKnown: true },
    ]);
  });
});
