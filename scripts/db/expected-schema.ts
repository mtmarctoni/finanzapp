/**
 * What each migration leaves behind in the catalog: the tables, columns,
 * indexes and constraints it creates. `baseline` refuses to record a
 * migration whose objects are missing, and `status` reports them, because
 * the hand-applied history of production cannot otherwise be trusted (a
 * `psql -f` run continues past errors, so a file may be only partly applied).
 *
 * Every migration must have an entry. __tests__/scripts/db-expected-schema.test.ts
 * fails when one is missing, or when a migration creates a table, column,
 * index or named constraint that its entry does not list.
 *
 * Data changes (backfills, UPDATEs) cannot be checked this way; see
 * docs/local-database.md.
 */
import { type CatalogSnapshot } from './schema-check';

export interface SchemaExpectation {
  /** Tables created, each with every column it must have. */
  tables?: Record<string, readonly string[]>;
  /** Columns added to existing tables. */
  columns?: Record<string, readonly string[]>;
  /** Index names (public schema). */
  indexes?: readonly string[];
  /** Constraint names, as `table.constraint`. */
  constraints?: readonly string[];
}

export const EXPECTED_SCHEMA: Record<string, SchemaExpectation> = {
  '00000000_initial_schema.sql': {
    tables: {
      users: ['id', 'name', 'email', 'created_at', 'updated_at'],
      finance_entries: [
        'id',
        'fecha',
        'tipo',
        'accion',
        'que',
        'plataforma_pago',
        'cantidad',
        'detalle1',
        'detalle2',
        'created_at',
        'updated_at',
        'user_id',
      ],
      recurring_records: [
        'id',
        'name',
        'amount',
        'frequency',
        'active',
        'last_generated',
        'created_at',
        'updated_at',
        'plataforma_pago',
        'accion',
        'tipo',
        'detalle1',
        'detalle2',
        'dia',
        'user_id',
      ],
    },
    constraints: [
      'users.users_pkey',
      'finance_entries.finance_entries_pkey',
      'recurring_records.recurring_records_pkey',
    ],
  },
  '20250420_add_quien_field.sql': {
    columns: {
      finance_entries: ['quien'],
      recurring_records: ['quien'],
    },
    indexes: ['idx_finance_entries_quien', 'idx_recurring_records_quien'],
  },
  '20250426_create_api_keys.sql': {
    tables: {
      api_keys: [
        'id',
        'user_id',
        'key_hash',
        'name',
        'is_active',
        'created_at',
        'updated_at',
        'last_used_at',
      ],
    },
    indexes: ['idx_api_keys_key_hash', 'idx_api_keys_user_id'],
    constraints: ['api_keys.api_keys_pkey', 'api_keys.api_keys_user_id_fkey'],
  },
  '20251228_create_crypto_transactions.sql': {
    tables: {
      crypto_transactions: [
        'id',
        'record_id',
        'transaction_type',
        'crypto_symbol',
        'amount',
        'price_at_transaction',
        'to_crypto_symbol',
        'to_amount',
        'from_wallet',
        'to_wallet',
        'fee',
        'fee_crypto',
        'notes',
        'transaction_date',
        'external_tx_id',
        'user_id',
        'created_at',
        'updated_at',
      ],
      crypto_wallets: [
        'id',
        'user_id',
        'name',
        'wallet_type',
        'address',
        'notes',
        'active',
        'created_at',
        'updated_at',
      ],
    },
    indexes: [
      'idx_crypto_transactions_user_id',
      'idx_crypto_transactions_record_id',
      'idx_crypto_transactions_crypto_symbol',
      'idx_crypto_transactions_transaction_date',
      'idx_crypto_transactions_transaction_type',
      'idx_crypto_wallets_user_id',
    ],
    constraints: [
      'crypto_transactions.crypto_transactions_pkey',
      'crypto_transactions.crypto_transactions_record_id_fkey',
      'crypto_wallets.crypto_wallets_pkey',
    ],
  },
  '20260524_add_indexes.sql': {
    indexes: [
      'idx_finance_entries_user_id',
      'idx_finance_entries_user_fecha',
      'idx_finance_entries_user_accion',
      'idx_finance_entries_user_tipo',
      'idx_recurring_records_user_id',
    ],
  },
  '20260822_create_crypto_prices.sql': {
    tables: { crypto_prices: ['symbol', 'price_eur', 'fetched_at'] },
    indexes: ['idx_crypto_prices_fetched_at'],
    constraints: ['crypto_prices.crypto_prices_pkey'],
  },
  '20260926_add_receipt_ingestion.sql': {
    tables: {
      merchants: [
        'id',
        'user_id',
        'canonical_name',
        'normalized_name',
        'tipo',
        'plataforma_pago',
        'veces_visto',
        'veces_confirmado',
        'veces_corregido',
        'created_at',
        'updated_at',
      ],
    },
    columns: {
      finance_entries: ['merchant_id', 'content_hash', 'origen', 'confianza'],
    },
    indexes: [
      'merchants_user_normalized_name_idx',
      'merchants_user_id_idx',
      'finance_entries_user_content_hash_idx',
      'finance_entries_origen_fecha_idx',
    ],
    constraints: [
      'merchants.merchants_pkey',
      'finance_entries.finance_entries_merchant_id_fkey',
    ],
  },
  '20260926_create_categories.sql': {
    tables: {
      categories: [
        'id',
        'user_id',
        'name',
        'active',
        'created_at',
        'updated_at',
      ],
    },
    indexes: ['idx_categories_user_active'],
    constraints: [
      'categories.categories_pkey',
      'categories.categories_user_id_name_key',
    ],
  },
  '20261011_create_safebox_movements.sql': {
    tables: {
      safebox_movements: [
        'id',
        'user_id',
        'movement_type',
        'amount',
        'note',
        'movement_date',
        'created_at',
        'updated_at',
      ],
    },
    indexes: ['idx_safebox_movements_user_date'],
    constraints: [
      'safebox_movements.safebox_movements_pkey',
      'safebox_movements.safebox_movements_type_check',
      'safebox_movements.safebox_movements_amount_check',
    ],
  },
  '20261208_add_entry_tags_dato_and_payment_counting.sql': {
    columns: {
      finance_entries: ['tags', 'dato_valor', 'dato_unidad'],
      recurring_records: ['tags', 'cuenta_pagos', 'plan_total'],
    },
    indexes: ['idx_finance_entries_tags'],
    constraints: ['finance_entries.finance_entries_dato_pair_check'],
  },
  '20261226_add_safebox_bills.sql': {
    columns: {
      safebox_movements: ['bills_500', 'bills_200', 'bills_100', 'bills_50'],
    },
    constraints: ['safebox_movements.safebox_movements_bills_check'],
  },
  '20261227_create_entry_changes.sql': {
    tables: {
      entry_changes: [
        'id',
        'user_id',
        'entry_id',
        'created_at',
        'action',
        'via',
        'actor_name',
        'api_key_id',
        'before',
        'after',
        'sent',
        'reason',
      ],
    },
    indexes: [
      'idx_entry_changes_entry',
      'idx_entry_changes_newest',
      'idx_entry_changes_key',
    ],
    constraints: [
      'entry_changes.entry_changes_pkey',
      'entry_changes.entry_changes_action_check',
      'entry_changes.entry_changes_entry_check',
    ],
  },
};

/**
 * Everything `migration` should have created that `catalog` lacks, as
 * readable strings. Throws when the migration has no entry, so a new
 * migration cannot be baselined unchecked.
 */
export function missingObjects(
  migration: string,
  catalog: CatalogSnapshot,
): string[] {
  const expected = EXPECTED_SCHEMA[migration] as SchemaExpectation | undefined;
  if (!expected) {
    throw new Error(
      `${migration} has no entry in scripts/db/expected-schema.ts, so its ` +
        'effects cannot be verified.',
    );
  }
  const missing: string[] = [];
  for (const [table, columns] of Object.entries(expected.tables ?? {})) {
    if (!catalog.tables.has(table)) {
      missing.push(`table ${table}`);
      continue;
    }
    for (const column of columns) {
      if (!catalog.columns.has(`${table}.${column}`)) {
        missing.push(`column ${table}.${column}`);
      }
    }
  }
  for (const [table, columns] of Object.entries(expected.columns ?? {})) {
    for (const column of columns) {
      if (!catalog.columns.has(`${table}.${column}`)) {
        missing.push(`column ${table}.${column}`);
      }
    }
  }
  for (const index of expected.indexes ?? []) {
    if (!catalog.indexes.has(index)) missing.push(`index ${index}`);
  }
  for (const constraint of expected.constraints ?? []) {
    if (!catalog.constraints.has(constraint)) {
      missing.push(`constraint ${constraint}`);
    }
  }
  return missing;
}
