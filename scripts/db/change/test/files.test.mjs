import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { describe, test } from 'node:test';

import { NEW, databaseWithRows } from './cases.mjs';

const FILES = readdirSync(
  new URL('../../../../db/migrations', import.meta.url),
);

const db = databaseWithRows();

describe('which files run', { concurrency: 8 }, () => {
  test('an empty database gets the list and every file, and prints only names', async () => {
    const fresh = await db.prepare({}, 'template0');
    const first = await fresh.go();
    assert.equal(first.status, 0, first.output);
    assert.deepEqual(
      first.stdout.trimEnd().split('\n'),
      FILES.flatMap((name) => [name, '  done']),
    );
    assert.equal(
      await fresh.sql(
        'SELECT count(*) FROM schema_migrations WHERE NOT baselined',
      ),
      String(FILES.length),
    );
    assert.equal((await fresh.go()).stdout.trim(), 'nothing new');
  });

  test('"new" and "status" change nothing', async () => {
    const fresh = await db.prepare('SELECT 1;', 'template0');
    const all = await fresh.go({}, 'new');
    assert.deepEqual(all.stdout.trim().split('\n'), [...FILES, NEW]);
    assert.equal(
      await fresh.sql("SELECT to_regclass('public.schema_migrations')"),
      '',
    );

    const one = await db.prepare('SELECT 1;');
    assert.equal((await one.go({}, 'new')).stdout, `${NEW}\n`);
    const status = await one.go({}, 'status');
    assert.match(status.stdout, /^done +00000000_initial_schema\.sql$/m);
    assert.match(status.stdout, /^new +20990101_new\.sql$/m);
    assert.equal(await one.content(), db.untouched);

    const none = await db.prepare({});
    assert.equal((await none.go({}, 'new')).stdout, '');
  });

  test('stops at tables without a list', async () => {
    const it = await db.prepare({}, 'template0');
    await it.sql('CREATE TABLE users (id int)');
    const result = await it.go();
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^STOP: .*no list/);
  });

  test('stops when a file changed after it ran', async () => {
    await db.stops(
      { [FILES[2]]: 'SELECT 1;', [NEW]: 'SELECT 1;' },
      `STOP: ${FILES[2]} changed after it ran here. Put it back, and write a new file instead`,
    );
  });

  test('stops when a file of the list is gone, unless that is right', async () => {
    const it = await db.prepare('SELECT 1;');
    await db.pg.sh(`rm /${it.database}/${FILES[3]}`);
    const result = await it.go();
    assert.equal(result.status, 1);
    assert.match(result.stdout, new RegExp(`^STOP: ${FILES[3]} ran here`));
    assert.equal(await it.content(), db.untouched);
    const other = await it.go({ OTHER_FILES: 'yes' });
    assert.equal(other.status, 0, other.output);
  });

  for (const name of [
    '20990101_New.sql',
    '20990101-new.sql',
    '2099_new.sql',
    '20990101_new.SQL',
    '20990101_new two.sql',
    'notes.md',
  ]) {
    test(`stops at a file with the name ${name}`, async () => {
      const result = await db.stops({ [name]: 'SELECT 1;' });
      assert.match(result.stdout, /^STOP: the name /);
    });
  }

  test('stops when the folder is empty', async () => {
    await db.pg.sh('mkdir /none');
    const it = await db.prepare({});
    const result = await it.go({ MIGRATIONS: '/none' });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^STOP: the folder has no files/);
  });

  // Postgres does not undo it. After a stop the counter could be behind its rows,
  // and then nobody could save a row any more.
  test('refuses setval before any file runs', async () => {
    const result = await db.stops(
      {
        '20990101_good.sql': 'ALTER TABLE codes ADD COLUMN extra int;',
        '20990102_counter.sql': "SELECT pg_catalog.SETVAL('kinds_id_seq', 1);",
      },
      'STOP: 20990102_counter.sql uses setval, which Postgres does not undo. See "Set a counter" in docs/database-changes.md',
    );
    assert.equal(
      await result.sql(
        "SELECT count(*) FROM information_schema.columns WHERE table_name = 'codes' AND column_name = 'extra'",
      ),
      '0',
    );
  });

  test('keeps the first file when the second one is stopped', async () => {
    const result = await db.change({
      '20990101_good.sql': 'ALTER TABLE codes ADD COLUMN extra int;',
      '20990102_bad.sql': 'DROP TABLE codes;',
      '20990103_later.sql': 'CREATE TABLE later (id int);',
    });
    assert.equal(result.status, 1);
    assert.equal(
      await result.sql(
        "SELECT name FROM schema_migrations WHERE name LIKE '2099%'",
      ),
      '20990101_good.sql',
    );
    assert.equal(await result.sql('SELECT count(extra) FROM codes'), '0');
    assert.equal(await result.sql("SELECT to_regclass('public.later')"), '');
  });

  test('a file without a command runs and is noted as done', async () => {
    await db.passes('-- Nothing to do.\n', 'New nothing', 'Goes away nothing');
    await db.passes('');
  });
});

describe('what the output shows', { concurrency: 8 }, () => {
  const PRIVATE =
    /mercadona|example\.com|secret-word|nobody|some-host|postgres:\/\//i;

  test('no value, also when the file tries', async () => {
    const printed = await db.passes(`SELECT * FROM finance_entries;
      DO $x$ BEGIN RAISE NOTICE '%', (SELECT que FROM finance_entries LIMIT 1); END $x$;
      SET client_min_messages = notice;
      DO $x$ BEGIN RAISE WARNING '%', (SELECT que FROM finance_entries LIMIT 1); END $x$;`);
    assert.doesNotMatch(printed.output, PRIVATE);
    const failed = await db.stops(
      `DO $x$ BEGIN RAISE EXCEPTION '%', (SELECT que FROM finance_entries LIMIT 1); END $x$;`,
      'undone: error P0001',
    );
    assert.doesNotMatch(failed.output, PRIVATE);
  });

  test('no value that a file puts into the structure', async () => {
    const result = await db.passes(
      `CREATE TYPE shop AS ENUM ();
       DO $x$ DECLARE v text := (SELECT que FROM finance_entries LIMIT 1); BEGIN
         EXECUTE format('ALTER TYPE shop ADD VALUE %L', v);
         EXECUTE format('ALTER TABLE finance_entries ADD CONSTRAINT known CHECK (que IN (%L))', v);
         EXECUTE format('ALTER TABLE codes ADD COLUMN shop text DEFAULT %L', v);
         EXECUTE format('ALTER TABLE codes ALTER COLUMN note SET DEFAULT %L', v);
         EXECUTE format('CREATE INDEX shops ON finance_entries (id) WHERE que = %L', v);
       END $x$;`,
      'New column codes.shop text',
      'index finance_entries.shops',
      'rule finance_entries.known',
      'type shop',
      'Different now column codes.note',
    );
    assert.doesNotMatch(result.output, PRIVATE);
  });

  test('the whole message, when it is asked for', async () => {
    const file =
      'ALTER TABLE finance_entries ALTER COLUMN que TYPE INTEGER USING que::integer;';
    const result = await db.change(file, { SHOW_ERRORS: 'yes' });
    assert.notEqual(result.status, 0);
    assert.match(result.output, /22P02.*Mercadona/);
  });

  for (const [name, address] of Object.entries({
    'a wrong user': 'postgres://nobody:secret-word@localhost:5432/base',
    'a wrong host': 'postgres://nobody:secret-word@some-host.invalid:5432/base',
    'a wrong port': 'postgres://nobody:secret-word@localhost:5999/base',
    'no such database':
      'postgres://postgres:secret-word@localhost:5432/some-host',
    'no address at all': 'secret-word',
  })) {
    test(`no address, with ${name}`, async () => {
      const result = await db.run('base', {
        DATABASE_URL: address,
        MIGRATIONS: '/migrations',
      });
      assert.equal(result.status, 1);
      assert.match(result.stdout, /^STOP: /);
      assert.doesNotMatch(result.stdout + result.stderr, PRIVATE);
    });
  }

  test('a pooled address is refused before anything connects', async () => {
    const result = await db.run('base', {
      DATABASE_URL:
        'postgres://nobody:secret-word@some-host-pooler.example.com/base',
      MIGRATIONS: '/migrations',
    });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^STOP: .*direct/);
    assert.doesNotMatch(result.stdout + result.stderr, PRIVATE);
  });
});
