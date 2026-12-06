/**
 * @jest-environment node
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  assertModifiableTarget,
  checksum,
  findTransactionConflicts,
  planMigrations,
  selectMigrationFiles,
  type MigrationFile,
} from '../../scripts/db/migrations';

import {
  hostFromConnectionString,
  isLocalConnectionString,
} from '@/lib/db-host';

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
    expect(() => selectMigrationFiles(['2025042_short_date.sql'])).toThrow();
    expect(() => selectMigrationFiles(['20250420_Upper.sql'])).toThrow();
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

  it('ignores keywords inside comments', () => {
    expect(
      findTransactionConflicts(
        '-- Do not use CONCURRENTLY here\n/* BEGIN; */\nCREATE TABLE t (id INT);',
      ),
    ).toEqual([]);
  });
});

describe('assertModifiableTarget', () => {
  const neon =
    'postgresql://user:pw@ep-example-pooler.c-8.us-east-1.aws.neon.tech/db?sslmode=require';

  it.each([
    'postgresql://finanzapp:finanzapp_dev@localhost:5432/finanzapp',
    'postgres://u:p@127.0.0.1:5433/db',
    'postgresql://u:p@[::1]:5432/db',
  ])('allows the local database %s', (url) => {
    expect(() => assertModifiableTarget(url, false)).not.toThrow();
  });

  it('refuses a remote database and names the host and the flag', () => {
    expect(() => assertModifiableTarget(neon, false)).toThrow(
      /ep-example-pooler\.c-8\.us-east-1\.aws\.neon\.tech[\s\S]*--allow-remote/,
    );
  });

  it('allows a remote database only with the explicit opt-in', () => {
    expect(assertModifiableTarget(neon, true)).toBe(
      'ep-example-pooler.c-8.us-east-1.aws.neon.tech',
    );
  });

  it('refuses a connection string whose host cannot be read', () => {
    expect(() => assertModifiableTarget('not a url', true)).toThrow(
      /cannot be confirmed/,
    );
  });

  it('does not mistake a host that merely contains "localhost"', () => {
    expect(
      isLocalConnectionString('postgres://u:p@localhost.evil.example/db'),
    ).toBe(false);
    expect(hostFromConnectionString('postgres://u:p@LOCALHOST/db')).toBe(
      'localhost',
    );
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
