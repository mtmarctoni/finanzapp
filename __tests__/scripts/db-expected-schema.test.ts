/**
 * @jest-environment node
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  EXPECTED_SCHEMA,
  missingObjects,
} from '../../scripts/db/expected-schema';
import { selectMigrationFiles } from '../../scripts/db/migrations';
import { type CatalogSnapshot } from '../../scripts/db/schema-check';

const dir = join(process.cwd(), 'db', 'migrations');
const migrations = selectMigrationFiles(readdirSync(dir));
const read = (name: string) => readFileSync(join(dir, name), 'utf8');

/** Split into statements after dropping comments. */
function statements(sql: string): string[] {
  return sql
    .replace(/--[^\n]*/g, ' ')
    .split(';')
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const COLUMN_KEYWORDS = new Set([
  'CONSTRAINT',
  'PRIMARY',
  'UNIQUE',
  'CHECK',
  'FOREIGN',
  'OR',
  'AND',
]);

/**
 * What a migration's SQL creates, read with simple patterns. Used only to
 * check the hand-written expectations; a migration too unusual for these
 * patterns still needs its entry written by hand.
 */
function created(sql: string) {
  const tables: Record<string, string[]> = {};
  const columns: Record<string, string[]> = {};
  const indexes: string[] = [];
  const constraints: string[] = [];
  for (const stmt of statements(sql)) {
    const table = /^CREATE TABLE IF NOT EXISTS (\w+) \((.*)\)$/i.exec(stmt);
    if (table) {
      const [, name, body] = table;
      // Top-level comma split: column definitions do not nest commas except
      // inside parentheses, which are skipped.
      let depth = 0;
      let current = '';
      const parts: string[] = [];
      for (const ch of body) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && depth === 0) {
          parts.push(current.trim());
          current = '';
        } else current += ch;
      }
      parts.push(current.trim());
      tables[name] = parts
        .map((p) => p.split(' ')[0])
        .filter((word) => !COLUMN_KEYWORDS.has(word.toUpperCase()));
      for (const c of stmt.matchAll(/CONSTRAINT (\w+)/gi)) {
        constraints.push(`${name}.${c[1]}`);
      }
      continue;
    }
    const alter = /^ALTER TABLE (\w+) (.*)$/i.exec(stmt);
    if (alter) {
      const [, name, rest] = alter;
      for (const c of rest.matchAll(/ADD COLUMN IF NOT EXISTS (\w+)/gi)) {
        (columns[name] ??= []).push(c[1]);
      }
      continue;
    }
    const index = /^CREATE (?:UNIQUE )?INDEX IF NOT EXISTS (\w+)/i.exec(stmt);
    if (index) indexes.push(index[1]);
  }
  return { tables, columns, indexes, constraints };
}

describe('EXPECTED_SCHEMA', () => {
  it('has an entry for every migration and none for missing files', () => {
    expect(Object.keys(EXPECTED_SCHEMA).toSorted()).toEqual(migrations);
  });

  describe.each(migrations)('%s', (name) => {
    const sql = created(read(name));
    const expected = EXPECTED_SCHEMA[name];

    it('lists every table it creates, with exactly its columns', () => {
      expect(Object.keys(expected.tables ?? {}).toSorted()).toEqual(
        Object.keys(sql.tables).toSorted(),
      );
      for (const [table, cols] of Object.entries(sql.tables)) {
        expect([...(expected.tables?.[table] ?? [])].toSorted()).toEqual(
          [...cols].toSorted(),
        );
      }
    });

    it('lists every column it adds', () => {
      expect(expected.columns ?? {}).toEqual(sql.columns);
    });

    it('lists every index it creates', () => {
      expect([...(expected.indexes ?? [])].toSorted()).toEqual(
        [...sql.indexes].toSorted(),
      );
    });

    it('lists every named constraint it creates', () => {
      for (const constraint of sql.constraints) {
        expect(expected.constraints).toContain(constraint);
      }
    });

    it('expects a primary key for every table it creates', () => {
      for (const table of Object.keys(sql.tables)) {
        expect(expected.constraints).toContain(`${table}.${table}_pkey`);
      }
    });
  });
});

function fullCatalog(): CatalogSnapshot {
  const catalog: CatalogSnapshot = {
    tables: new Set(),
    columns: new Set(),
    indexes: new Set(),
    constraints: new Set(),
  };
  for (const expected of Object.values(EXPECTED_SCHEMA)) {
    for (const [table, cols] of Object.entries(expected.tables ?? {})) {
      catalog.tables.add(table);
      for (const c of cols) catalog.columns.add(`${table}.${c}`);
    }
    for (const [table, cols] of Object.entries(expected.columns ?? {})) {
      for (const c of cols) catalog.columns.add(`${table}.${c}`);
    }
    for (const i of expected.indexes ?? []) catalog.indexes.add(i);
    for (const c of expected.constraints ?? []) catalog.constraints.add(c);
  }
  return catalog;
}

describe('missingObjects', () => {
  it('reports nothing when every expected object exists', () => {
    const catalog = fullCatalog();
    for (const name of migrations) {
      expect(missingObjects(name, catalog)).toEqual([]);
    }
  });

  it('lists exactly what is missing', () => {
    const catalog = fullCatalog();
    catalog.tables.delete('crypto_wallets');
    catalog.columns.delete('finance_entries.origen');
    catalog.indexes.delete('finance_entries_origen_fecha_idx');
    expect(
      missingObjects('20251228_create_crypto_transactions.sql', catalog),
    ).toEqual(['table crypto_wallets']);
    expect(
      missingObjects('20260926_add_receipt_ingestion.sql', catalog),
    ).toEqual([
      'column finance_entries.origen',
      'index finance_entries_origen_fecha_idx',
    ]);
  });

  it('refuses a migration without expectations', () => {
    expect(() => missingObjects('20991231_unknown.sql', fullCatalog())).toThrow(
      /no entry/,
    );
  });
});
