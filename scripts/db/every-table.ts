import type { VercelPoolClient } from '@vercel/postgres';

/**
 * A second invented user with a row in every table. The tests of the screens
 * expect that the test user starts with empty lists, so these rows are not
 * theirs.
 *
 * CI runs each new migration on this data. On an empty table a mistake stays
 * hidden, for example a new column that must have a value and gets none.
 */
export async function fillEveryTable(client: VercelPoolClient): Promise<void> {
  await client.query(`
    DELETE FROM crypto_transactions WHERE user_id = 'every-table';
    DELETE FROM finance_entries WHERE user_id = 'every-table';
    DELETE FROM recurring_records WHERE user_id = 'every-table';
    DELETE FROM merchants WHERE user_id = 'every-table';
    DELETE FROM categories WHERE user_id = 'every-table';
    DELETE FROM crypto_wallets WHERE user_id = 'every-table';
    DELETE FROM safebox_movements WHERE user_id = 'every-table';
    DELETE FROM entry_changes WHERE user_id = 'every-table';
    DELETE FROM api_keys WHERE user_id = 'every-table';
    DELETE FROM users WHERE id = 'every-table';
    DELETE FROM crypto_prices WHERE symbol = 'EVERYTABLE';

    INSERT INTO users (id, name, email)
    VALUES ('every-table', 'Every Table', 'every-table@example.com');
    INSERT INTO categories (user_id, name) VALUES ('every-table', 'Comida');
    INSERT INTO merchants (id, user_id, canonical_name, normalized_name, tipo, plataforma_pago, veces_visto)
    VALUES ('00000000-0000-4000-8000-000000000001', 'every-table', 'Bar Luna', 'bar luna', 'Comida', 'Tarjeta', 1);
    INSERT INTO finance_entries (
      id, fecha, tipo, accion, que, plataforma_pago, cantidad, detalle1, detalle2, quien, user_id,
      origen, merchant_id, confianza, tags, dato_valor, dato_unidad
    ) VALUES (
      'every-table', '2026-12-20T12:00:00Z', 'Comida', 'Gasto', 'Bares', 'Tarjeta', 6.255, 'cena', 'Bar Luna',
      'Yo', 'every-table', 'manual', '00000000-0000-4000-8000-000000000001', 0.95, '{viaje}', 172, 'km'
    );
    INSERT INTO entry_changes (user_id, entry_id, action, via, actor_name, after)
    SELECT user_id, id, 'created', 'agent', 'Atlas', to_jsonb(e) - 'updated_at'
      FROM finance_entries e WHERE id = 'every-table';
    INSERT INTO recurring_records (
      name, accion, tipo, detalle1, detalle2, amount, every_n, unit, first_dates, starts_on, ends_on,
      refused_entries, active, plataforma_pago, user_id, last_generated, tags, plan_total
    ) VALUES (
      'Gimnasio', 'Gasto', 'Ocio', 'Gimnasio', 'Cuota', 45.9, 1, 'month', '{2027-01-10}', '2027-01-01', '2027-12-31',
      '{no-real-entry}', true, 'Tarjeta', 'every-table', '2026-12-10T12:00:00Z', '{deporte}', 12
    );
    INSERT INTO recurring_due_dates (record_id, due_date, entry_id, found)
    SELECT id, '2027-01-10', 'every-table', true
      FROM recurring_records WHERE user_id = 'every-table';
    INSERT INTO safebox_movements (
      user_id, movement_type, amount, note, movement_date, bills_500, bills_200, bills_100, bills_50
    ) VALUES ('every-table', 'count', 450, 'inicio', '2026-12-20T12:00:00Z', 0, 2, 0, 1);
    INSERT INTO api_keys (user_id, key_hash, name, last_used_at)
    VALUES ('every-table', 'no-real-key', 'Atlas', '2026-12-20T12:00:00Z');
    INSERT INTO crypto_wallets (user_id, name, wallet_type, address, notes)
    VALUES ('every-table', 'Cartera', 'software', 'no-real-address', 'prueba');
    INSERT INTO crypto_transactions (
      record_id, transaction_type, crypto_symbol, amount, price_at_transaction, to_crypto_symbol, to_amount,
      from_wallet, to_wallet, fee, fee_crypto, notes, transaction_date, external_tx_id, user_id
    ) VALUES (
      'every-table', 'swap', 'BTC', 0.01, 60000, 'ETH', 0.2, 'Cartera', 'Cartera', 0.0001, 'BTC', 'prueba',
      '2026-12-20T12:00:00Z', 'no-real-id', 'every-table'
    );
    INSERT INTO crypto_prices (symbol, price_eur) VALUES ('EVERYTABLE', 1.5);
  `);

  const tables = await client.query<{ name: string }>(
    `SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public'`,
  );
  for (const { name } of tables.rows) {
    const { rowCount } = await client.query(`SELECT FROM ${name} LIMIT 1`);
    if (rowCount === 0) {
      throw new Error(
        `The table ${name} has no test row. Add one in scripts/db/every-table.ts.`,
      );
    }
  }
}
