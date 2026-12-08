/**
 * @jest-environment node
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  checksum,
  findTransactionConflicts,
  planMigrations,
  selectMigrationFiles,
  type MigrationFile,
} from '../../scripts/db/migrations';

const file = (name: string, sql = `-- ${name}`): MigrationFile => ({
  name,
  sql,
  checksum: checksum(sql),
});

describe('selectMigrationFiles', () => {
  it('keeps only .sql files and sorts them by name', () => {
    expect(
      selectMigrationFiles([
        '20260926_create_categories.sql',
        'README.md',
        '00000000_initial_schema.sql',
        '20260926_add_receipt_ingestion.sql',
        '20250420_add_quien_field.sql',
      ]),
    ).toEqual([
      '00000000_initial_schema.sql',
      '20250420_add_quien_field.sql',
      '20260926_add_receipt_ingestion.sql',
      '20260926_create_categories.sql',
    ]);
  });

  it('rejects a .sql file that does not follow the naming pattern', () => {
    expect(() =>
      selectMigrationFiles(['20250420_ok.sql', 'add-thing.sql']),
    ).toThrow(/add-thing\.sql/);
    expect(() => selectMigrationFiles(['2025042_short_date.sql'])).toThrow(
      /2025042_short_date\.sql/,
    );
    expect(() => selectMigrationFiles(['20250420_Upper.sql'])).toThrow(
      /20250420_Upper\.sql/,
    );
  });
});

describe('planMigrations', () => {
  const files = [
    file('00000000_initial_schema.sql'),
    file('20250420_add_quien_field.sql'),
    file('20260524_add_indexes.sql'),
  ];

  it('treats every file as pending on an empty history', () => {
    const plan = planMigrations(files, []);
    expect(plan.pending.map((f) => f.name)).toEqual(files.map((f) => f.name));
    expect(plan.outOfOrder).toEqual([]);
  });

  it('returns only unrecorded files, in run order', () => {
    const plan = planMigrations(files, [
      { name: files[0].name, checksum: files[0].checksum },
    ]);
    expect(plan.pending.map((f) => f.name)).toEqual([
      '20250420_add_quien_field.sql',
      '20260524_add_indexes.sql',
    ]);
  });

  it('has nothing pending when every file is recorded', () => {
    const plan = planMigrations(
      files,
      files.map((f) => ({ name: f.name, checksum: f.checksum })),
    );
    expect(plan).toEqual({
      pending: [],
      missingFiles: [],
      changedFiles: [],
      outOfOrder: [],
    });
  });

  it('flags a pending file older than the newest applied one', () => {
    const plan = planMigrations(files, [
      { name: files[0].name, checksum: files[0].checksum },
      { name: files[2].name, checksum: files[2].checksum },
    ]);
    expect(plan.pending.map((f) => f.name)).toEqual([
      '20250420_add_quien_field.sql',
    ]);
    expect(plan.outOfOrder).toEqual(['20250420_add_quien_field.sql']);
  });

  it('reports files edited after they were applied', () => {
    const plan = planMigrations(files, [
      { name: files[0].name, checksum: checksum('something else') },
    ]);
    expect(plan.changedFiles).toEqual(['00000000_initial_schema.sql']);
  });

  it('reports recorded migrations whose file is gone', () => {
    const plan = planMigrations(files, [
      { name: '20240101_removed.sql', checksum: 'x' },
    ]);
    expect(plan.missingFiles).toEqual(['20240101_removed.sql']);
    // A missing file says nothing about order: it must not mark the real
    // files as out of order.
    expect(plan.outOfOrder).toEqual([]);
  });
});

describe('findTransactionConflicts', () => {
  it('accepts ordinary DDL and DML', () => {
    expect(
      findTransactionConflicts(
        'CREATE TABLE IF NOT EXISTS t (id INT);\nUPDATE t SET id = 1;',
      ),
    ).toEqual([]);
  });

  it('rejects statements that cannot run inside a transaction', () => {
    expect(
      findTransactionConflicts('CREATE INDEX CONCURRENTLY i ON t (id);'),
    ).toHaveLength(1);
    expect(findTransactionConflicts('VACUUM t;')).toHaveLength(1);
  });

  it('rejects files that manage their own transaction', () => {
    expect(
      findTransactionConflicts('BEGIN;\nCREATE TABLE t (id INT);\nCOMMIT;'),
    ).toHaveLength(1);
  });

  it('accepts PL/pgSQL blocks, whose BEGIN ... END is not a transaction', () => {
    expect(
      findTransactionConflicts(
        [
          'DO $$',
          'BEGIN',
          '  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = $q$x$q$) THEN',
          "    CREATE TYPE x AS ENUM ('a');",
          '  END IF;',
          'END',
          '$$;',
          'CREATE FUNCTION f() RETURNS void AS $body$',
          'BEGIN',
          '  PERFORM 1;',
          'END;',
          '$body$ LANGUAGE plpgsql;',
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  it('still rejects transaction control outside a dollar-quoted block', () => {
    expect(
      findTransactionConflicts('DO $$ BEGIN PERFORM 1; END $$;\nCOMMIT;'),
    ).toHaveLength(1);
  });

  it('ignores keywords inside comments', () => {
    expect(
      findTransactionConflicts(
        '-- Do not use CONCURRENTLY here\n/* BEGIN; */\nCREATE TABLE t (id INT);',
      ),
    ).toEqual([]);
  });
});

describe('db/migrations', () => {
  const dir = join(process.cwd(), 'db', 'migrations');
  const names = selectMigrationFiles(readdirSync(dir));

  it('starts with the initial schema', () => {
    expect(names[0]).toBe('00000000_initial_schema.sql');
  });

  it.each(names)('%s can run inside the runner transaction', (name) => {
    expect(
      findTransactionConflicts(readFileSync(join(dir, name), 'utf8')),
    ).toEqual([]);
  });
});
