import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { has, databaseWithRows } from './cases.mjs';

const GUIDE = readFileSync(
  new URL('../../../../docs/database-changes.md', import.meta.url),
  'utf8',
);

/** The SQL in one part of the guide, one text for each block. */
const recipe = (heading) =>
  [
    ...(GUIDE.split(`\n### ${heading}\n`)[1] ?? '')
      .split(/\n##+ /)[0]
      .matchAll(/```sql\n(.*?)```/gs),
  ].map(([, sql]) => sql);

const db = databaseWithRows();

describe('good changes', { concurrency: 8 }, () => {
  test('a column with a default', async () => {
    await db.passes(
      "ALTER TABLE finance_entries ADD COLUMN extra TEXT NOT NULL DEFAULT 'x';",
      'New column finance_entries.extra text not null',
      'Goes away nothing',
      'On purpose the file announces nothing',
    );
  });
  test('a table, and rows for an old one', async () => {
    await db.passes(
      `CREATE TABLE notes (id int PRIMARY KEY, body text);
       CREATE INDEX ON notes (body);
       INSERT INTO categories (user_id, name) VALUES ('u', 'Nueva');`,
      'New rows in categories',
      'table notes',
      'Goes away nothing',
    );
  });
  test('an index and a rule', async () => {
    await db.passes(
      `CREATE INDEX idx_code ON codes (code);
       ALTER TABLE codes ADD CONSTRAINT code_ok CHECK (code <> '');`,
      'New index codes.idx_code',
      'rule codes.code_ok',
    );
  });
  test('two decimals become any number of them', async () => {
    await db.passes(
      'ALTER TABLE finance_entries ALTER COLUMN confianza TYPE NUMERIC;',
      'Different now column finance_entries.confianza: numeric(3,2) -> numeric',
      'Goes away nothing',
    );
  });
  test('a fixed number of decimals that every value already has', async () => {
    await db.passes(
      'ALTER TABLE recurring_records ALTER COLUMN amount TYPE NUMERIC(10,2);',
      'Different now column recurring_records.amount: numeric not null -> numeric(10,2) not null',
      'New nothing',
    );
  });
  test('a short text becomes a long one, a number becomes a big one', async () => {
    await db.passes(
      `ALTER TABLE recurring_records ALTER COLUMN name TYPE TEXT, ALTER COLUMN dia TYPE BIGINT;`,
      'Different now column recurring_records.dia: smallint not null -> bigint not null',
      'column recurring_records.name: character varying(255) not null -> text not null',
    );
  });
  test('a date becomes a time, a yes becomes a 1, a fixed text becomes a free one', async () => {
    await db.passes(
      `ALTER TABLE kinds ALTER COLUMN d TYPE timestamptz, ALTER COLUMN sum TYPE text;
       ALTER TABLE recurring_records ALTER COLUMN active DROP DEFAULT, ALTER COLUMN active TYPE int USING active::int;`,
      'Different now column kinds.d: date -> timestamp with time zone',
    );
  });
  test('parts of the structure that are easy to miss', async () => {
    await db.passes(
      `CREATE RULE quiet AS ON INSERT TO codes DO INSTEAD NOTHING;
       ALTER TABLE codes ENABLE ROW LEVEL SECURITY, ALTER COLUMN code TYPE text COLLATE "C";
       ALTER TABLE empty_one SET UNLOGGED;
       CREATE SEQUENCE numbers;`,
      'New rewrite codes.quiet',
      'sequence numbers',
      'Different now column codes.code',
      'table codes: plain -> row security',
      'table empty_one: plain -> unlogged',
    );
  });
  test('a table with ten kinds of columns gets one more', async () => {
    await db.passes('ALTER TABLE kinds ADD COLUMN h int;');
  });
  test('the page counts the tables without the list', async () => {
    const result = await db.passes('SELECT 1;');
    const tables = await result.sql(
      "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'",
    );
    assert.ok(
      has(result, `Old rows all kept, none changed, in ${tables} tables`),
      result.output,
    );
  });
});

describe('what a file changes on purpose', { concurrency: 8 }, () => {
  test('removes a column', async () => {
    await db.passes(
      `-- removes: finance_entries.detalle2
       -- removes: codes.note
       ALTER TABLE finance_entries DROP COLUMN detalle2;
       ALTER TABLE codes DROP COLUMN note;`.replace(/^ +/gm, ''),
      'On purpose removes codes.note, which has a value in 0% of the rows',
      'removes finance_entries.detalle2, which has a value in 100% of the rows',
      'Goes away column codes.note',
      'column finance_entries.detalle2',
    );
  });
  test('removes a table', async () => {
    await db.passes(
      '-- removes: codes\n-- removes: empty_one\nDROP TABLE codes, empty_one;',
      'On purpose removes the table codes, which has rows',
      'removes the table empty_one, which is empty',
      'Goes away table codes',
      'table empty_one',
    );
  });
  test('changes a column', async () => {
    await db.passes(
      `-- changes: finance_entries.detalle1
-- changes: finance_entries.detalle2
UPDATE finance_entries SET detalle1 = upper(detalle1) WHERE detalle1 = 'nota 3';
UPDATE finance_entries SET detalle2 = 'y' WHERE id = 'e42';`,
      'On purpose changes finance_entries.detalle1 in 14% of the rows',
      'changes finance_entries.detalle2 in less than 1% of the rows',
    );
  });
  test('changes what a column holds', async () => {
    await db.passes(
      `-- changes: codes.code
ALTER TABLE codes ALTER COLUMN code TYPE INTEGER USING code::integer;`,
      'On purpose changes codes.code in 50% of the rows',
    );
    await db.passes(
      `-- changes: codes.code
ALTER TABLE codes ALTER COLUMN code TYPE text[] USING ARRAY[code];`,
      'On purpose changes codes.code in 100% of the rows',
    );
  });
  test('says so when two rows swap their values', async () => {
    await db.passes(
      `-- changes: codes.code
UPDATE codes SET code = CASE id WHEN 1 THEN '42' ELSE '007' END;`,
      'On purpose changes codes.code in 100% of the rows',
    );
  });
  test('removes rows', async () => {
    await db.passes(
      '-- removes rows: recurring_records\nDELETE FROM recurring_records WHERE dia > 20;',
      'On purpose removes 20% of the rows of recurring_records',
      'Old rows all kept, none changed, except what the file announces, in 15 tables',
    );
  });
  test('announces rows that are not there', async () => {
    await db.passes(
      "-- removes rows: codes\n-- changes: codes.code\nDELETE FROM codes WHERE code = 'none';",
      'On purpose removes 0% of the rows of codes',
      'changes codes.code in 0% of the rows',
    );
  });
});

describe('changes that lose something', { concurrency: 8 }, () => {
  const cases = {
    'one character in a column of fixed length': [
      "UPDATE kinds SET sum = overlay(sum placing 'x' from 8) WHERE id = 3;",
      'Stop old rows of kinds are not the same any more, in: sum',
    ],
    'one value inside a json column': [
      `UPDATE kinds SET a = '{"x": 1.1}' WHERE id = 3;`,
      'Stop old rows of kinds are not the same any more, in: a',
    ],
    'one value inside a jsonb column': [
      `UPDATE kinds SET b = '{"x": 1.1}' WHERE id = 3;`,
      'Stop old rows of kinds are not the same any more, in: b',
    ],
    'an empty value that is filled in': [
      'UPDATE kinds SET f = false WHERE id = 3;',
      'Stop old rows of kinds are not the same any more, in: f',
    ],
    'an amount with a third decimal is rounded': [
      'ALTER TABLE finance_entries ALTER COLUMN cantidad TYPE NUMERIC(10,2);',
      'Stop old rows of finance_entries are not the same any more, in: cantidad',
    ],
    'amounts lose their cents': [
      'ALTER TABLE finance_entries ALTER COLUMN cantidad TYPE INTEGER;',
    ],
    'dates lose their time': [
      'ALTER TABLE finance_entries ALTER COLUMN fecha TYPE DATE;',
      'Stop old rows of finance_entries are not the same any more, in: fecha',
    ],
    'the text 007 becomes the number 7': [
      'ALTER TABLE codes ALTER COLUMN code TYPE INTEGER USING code::integer;',
    ],
    'two rows swap their values': [
      "UPDATE codes SET code = CASE id WHEN 1 THEN '42' ELSE '007' END;",
      'Stop old rows of codes are not the same any more',
    ],
    'a date gets a time with its new type': [
      "ALTER TABLE kinds ALTER COLUMN d TYPE timestamptz USING d + time '21:00';",
      'Stop old rows of kinds are not the same any more, in: d',
    ],
    'a whole number gets a part with its new type': [
      'ALTER TABLE recurring_records ALTER COLUMN dia DROP DEFAULT, ALTER COLUMN dia TYPE numeric USING dia + 0.4;',
      'Stop old rows of recurring_records are not the same any more, in: dia',
    ],
    'every yes becomes a 7': [
      'ALTER TABLE recurring_records ALTER COLUMN active DROP DEFAULT, ALTER COLUMN active TYPE int USING 7;',
      'Stop old rows of recurring_records are not the same any more, in: active',
    ],
    'a text gets spaces up to a fixed length': [
      'ALTER TABLE finance_entries ALTER COLUMN accion TYPE char(20);',
      'Stop old rows of finance_entries are not the same any more, in: accion',
    ],
    'a trigger deletes rows at the very end': [
      `CREATE FUNCTION tidy() RETURNS trigger LANGUAGE plpgsql AS
         $x$ BEGIN DELETE FROM public.recurring_records WHERE dia > 20; RETURN NULL; END $x$;
       CREATE CONSTRAINT TRIGGER tidy AFTER UPDATE ON codes DEFERRABLE INITIALLY DEFERRED
         FOR EACH ROW EXECUTE FUNCTION tidy();
       UPDATE codes SET note = note;`,
      'Stop old rows of recurring_records are gone',
    ],
    'a table is built again, and its counter starts again': [
      `CREATE TABLE kinds2 (LIKE kinds INCLUDING ALL);
       INSERT INTO kinds2 OVERRIDING SYSTEM VALUE SELECT * FROM kinds;
       DROP TABLE kinds; ALTER TABLE kinds2 RENAME TO kinds;`,
      'Stop the counter of kinds.id is behind its rows, so a new row could not be saved',
    ],
    'a counter goes back to a number that is in use': [
      'ALTER SEQUENCE kinds_id_seq RESTART WITH 3;',
      'Stop the counter of kinds.id is behind its rows, so a new row could not be saved',
    ],
    'the text of a changed zone': [
      "SET timezone = 'Asia/Tokyo'; ALTER TABLE finance_entries ALTER COLUMN fecha TYPE timestamp;",
    ],
    'more columns than the file announces': [
      "-- changes: finance_entries.detalle1\nUPDATE finance_entries SET detalle1 = 'a', detalle2 = 'b' WHERE id = 'e42';",
      'Stop old rows of finance_entries are not the same any more, in: detalle2',
    ],
    'a row, next to an announced column': [
      "-- changes: finance_entries.detalle1\nUPDATE finance_entries SET detalle1 = 'a'; DELETE FROM finance_entries WHERE id = 'e42';",
      'Stop old rows of finance_entries are gone',
    ],
    'a changed row, next to announced removed rows': [
      '-- removes rows: recurring_records\nDELETE FROM recurring_records WHERE dia > 20; UPDATE recurring_records SET amount = 99 WHERE dia = 1;',
      'Stop old rows of recurring_records are not the same any more',
    ],
    'a column that the file does not announce': [
      '-- removes: finance_entries.detalle2\nALTER TABLE finance_entries DROP COLUMN detalle2, DROP COLUMN detalle1;',
      'Stop the column finance_entries.detalle1 is gone, and the file does not announce it',
    ],
    'a column with a new name': [
      'ALTER TABLE codes RENAME COLUMN code TO code2;',
      'Stop the column codes.code is gone, and the file does not announce it',
    ],
    'a table': [
      'DROP TABLE codes;',
      'Stop the table codes is gone, and the file does not announce it',
    ],
    'an empty table': [
      'DROP TABLE empty_one;',
      'Stop the table empty_one is gone, and the file does not announce it',
    ],
    'a table inside a block of code': [
      "DO $x$ BEGIN EXECUTE 'TRUNCATE recurring_records CASCADE'; END $x$;",
      'Stop old rows of recurring_records are gone',
    ],
    'a column that goes with its type': [
      'DROP TYPE size CASCADE;',
      'Stop the column kinds.g is gone, and the file does not announce it',
    ],
    'a table that becomes a view': [
      'ALTER TABLE codes RENAME TO codes_old; CREATE VIEW codes AS SELECT * FROM codes_old;',
      'Stop the table codes is gone, and the file does not announce it',
    ],
    'the list of finished files': [
      "DELETE FROM schema_migrations WHERE name LIKE '2025%';",
      'Stop old rows of schema_migrations are gone',
    ],
  };
  for (const [name, [file, ...lines]] of Object.entries(cases)) {
    test(name, async () => {
      const result = await db.stops(file, ...lines, 'undone');
      assert.match(result.output, /^ +Stop /m);
    });
  }

  test('an announcement that is not true', async () => {
    await db.stops(
      '-- removes: codes.note\nSELECT 1;',
      'Stop the file announces "removes: codes.note", but it is still there',
    );
    await db.stops(
      '-- removes: codes.nota\nALTER TABLE codes DROP COLUMN note;',
      'Stop the file announces "removes: codes.nota", but there is no such table or column',
      'the column codes.note is gone, and the file does not announce it',
    );
    await db.stops(
      "-- changes: codes\nUPDATE codes SET code = 'x';",
      'Stop the file announces "changes: codes", but there is no such column',
    );
  });
});

describe('files that do not run', { concurrency: 8 }, () => {
  const cases = {
    'a new column without a value': [
      'ALTER TABLE codes ADD COLUMN extra TEXT NOT NULL;',
      '23502',
    ],
    'a text that is no number': [
      'ALTER TABLE finance_entries ALTER COLUMN que TYPE INTEGER USING que::integer;',
      '22P02',
    ],
    'a second user with the same key': [
      "INSERT INTO users (id, name, email) VALUES ('u', 'Test', 'test@example.com');",
      '23505',
    ],
    'a word that is no SQL': ['ALTER TABEL codes;', '42601'],
    'the end of the transaction': [
      'DELETE FROM recurring_records; COMMIT; BEGIN;',
      '0A000',
    ],
    'the end of the transaction inside a block': [
      'DELETE FROM recurring_records; DO $x$ BEGIN COMMIT; END $x$;',
      '2D000',
    ],
    'a command for psql': ['\\! touch /tmp/touched\nSELECT 1;', '42601'],
    'a rule that only fails at the end': [
      `CREATE TABLE later (code int REFERENCES codes (id) DEFERRABLE INITIALLY DEFERRED);
       INSERT INTO later VALUES (99);`,
      '23503',
    ],
  };
  for (const [name, [file, code]] of Object.entries(cases)) {
    test(name, async () => {
      const result = await db.stops(file);
      assert.match(
        result.output,
        new RegExp(`^  undone: .*\\b${code}\\b`, 'm'),
      );
    });
  }

  test('no command for psql ran', async () => {
    await db.stops('\\! touch /tmp/touched-again\n', 'undone: error 42601');
    assert.notEqual((await db.pg.sh('ls /tmp/touched*')).status, 0);
  });
});

describe('the recipes of the guide', () => {
  // Between the two files, two versions of the app can save entries. The old one
  // knows only detalle2, the new one only comercio.
  test('a column gets another name, and no value is lost', async () => {
    const files = recipe('A column with another name');
    assert.equal(files.length, 2);
    const it = await db.prepare(files[0]);
    const added = await it.go();
    assert.equal(added.status, 0, added.output);

    const save = async (id, column, value) =>
      await it.sql(
        `INSERT INTO finance_entries (id, fecha, tipo, accion, que, plataforma_pago, cantidad, user_id, ${column})
         VALUES ('${id}', now(), 'Comida', 'Gasto', 'Prueba', 'Tarjeta', 1, 'u', '${value}')`,
      );
    const correct = async (id, column, value) =>
      await it.sql(
        `UPDATE finance_entries SET ${column} = '${value}' WHERE id = '${id}'`,
      );
    await save('by-old', 'detalle2', 'a');
    await save('by-new', 'comercio', 'b');
    await correct('e1', 'detalle2', 'c');
    await correct('e2', 'comercio', 'd');
    // Each one corrects what the other one saved.
    await correct('by-old', 'comercio', 'A');
    await correct('by-new', 'detalle2', 'B');
    assert.equal(
      await it.sql(
        'SELECT count(*) FROM finance_entries WHERE comercio IS DISTINCT FROM detalle2',
      ),
      '0',
    );

    await db.pg.sh(`cat > /${it.database}/20990102_second.sql`, {
      input: files[1],
    });
    // One value is not in the new column. So the old column stays.
    const trigger = (state) =>
      `ALTER TABLE finance_entries ${state} TRIGGER same_comercio;`;
    await it.sql(
      `${trigger('DISABLE')} UPDATE finance_entries SET comercio = NULL WHERE id = 'e3'; ${trigger('ENABLE')}`,
    );
    const stopped = await it.go();
    assert.ok(
      has(stopped, 'undone: a row breaks a new rule (error 23514)'),
      stopped.output,
    );
    await correct('e3', 'comercio', 'x');
    const removed = await it.go();
    assert.equal(removed.status, 0, removed.output);
    assert.equal(
      await it.sql(
        "SELECT string_agg(comercio, ' ' ORDER BY id) FROM finance_entries WHERE id IN ('by-new', 'by-old', 'e1', 'e2', 'e3')",
      ),
      'B A c d x',
    );
  });

  test('a counter goes to the next free number', async () => {
    const files = recipe('Set a counter');
    assert.equal(files.length, 1);
    const it = await db.prepare(
      `ALTER SEQUENCE entry_changes_id_seq RESTART; ${files[0]}`,
    );
    const save = async (rows) =>
      await it.sql(
        `INSERT INTO entry_changes (user_id, action, via)
         SELECT 'u', 'refused', 'app' FROM generate_series(1, ${rows}) RETURNING id`,
      );
    await save(3);
    const result = await it.go();
    assert.equal(result.status, 0, result.output);
    assert.equal(await save(1), '4');
  });
});
