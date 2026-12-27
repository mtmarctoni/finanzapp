/**
 * @jest-environment node
 */
/**
 * Crypto on a real Postgres (see real-database.ts). Every field goes in and
 * comes back. So CI notices a migration that takes a column away while the app
 * still uses it.
 */
import { randomUUID } from 'node:crypto';

import { listUserSymbols } from '@/lib/crypto/holdings';
import { computePortfolio } from '@/lib/crypto/portfolio';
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

const USER = `crypto-it-${randomUUID()}`;
const ENTRY = randomUUID();
// Invented coins, so nobody asks for their price over the network.
const COIN = 'CRYPTOIT';
const OTHER_COIN = 'CRYPTOIT2';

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
    await run('DELETE FROM crypto_prices WHERE symbol = ANY($1)', [
      [COIN, OTHER_COIN],
    ]);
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

  it('adds up what is left, as the Cripto page shows it', async () => {
    const exchange = {
      ...EXCHANGE,
      cryptoSymbol: COIN,
      toCryptoSymbol: OTHER_COIN,
      feeCrypto: COIN,
    };
    const deposit = {
      ...exchange,
      transactionType: 'deposit',
      amount: 2,
      priceAtTransaction: 100,
      fee: 0,
      transactionDate: '2026-12-19T12:00:00.000Z',
    } satisfies CryptoTransactionFormData;
    await insertTransaction(deposit, USER);
    await insertTransaction(exchange, USER);
    await run(
      'INSERT INTO crypto_prices (symbol, price_eur) VALUES ($1, 120), ($2, 10)',
      [COIN, OTHER_COIN],
    );

    // Two coins cost 200. Half a coin becomes the other one, a quarter is the fee.
    expect((await computePortfolio(USER)).positions).toMatchObject([
      {
        symbol: COIN,
        amount: 1.25,
        costBasis: 125,
        realizedPL: -25,
        currentValue: 150,
      },
      {
        symbol: OTHER_COIN,
        amount: 9.25,
        costBasis: 50,
        realizedPL: 0,
        currentValue: 92.5,
      },
    ]);
    expect(await listUserSymbols(USER)).toEqual([COIN, OTHER_COIN]);
  });

  it('reads a price that it knows', async () => {
    await run(
      'INSERT INTO crypto_prices (symbol, price_eur) VALUES ($1, 1.5)',
      [COIN],
    );
    expect(await getPricesForSymbols([COIN])).toMatchObject([
      { symbol: COIN, priceEur: 1.5, stale: false, priceKnown: true },
    ]);
  });
});
