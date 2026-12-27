import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { databaseWithRows } from './cases.mjs';

const entry = (id) => `
  INSERT INTO finance_entries (id, fecha, tipo, accion, que, plataforma_pago, cantidad, user_id)
  VALUES ('${id}', now(), 'Comida', 'Gasto', 'Prueba', 'Tarjeta', 1, 'u');`;

const SLEEPS = "wait_event = 'PgSleep'";
const WAITS_FOR_A_TABLE = "wait_event_type = 'Lock'";

// Nothing here waits for a number of seconds, because a busy computer needs more
// of them. A session goes on when it sees what another one does. After a minute it
// gives up, and the test fails.
const until = (state, database = 'current_database()') => `
  DO $u$ BEGIN
    FOR i IN 1..3000 LOOP
      IF EXISTS (SELECT FROM pg_stat_activity
                  WHERE datname = ${database} AND pid <> pg_backend_pid() AND ${state}) THEN
        RETURN;
      END IF;
      PERFORM pg_sleep(0.02);
      PERFORM pg_stat_clear_snapshot();
    END LOOP;
    RAISE EXCEPTION 'no session got there';
  END $u$;`;

const db = databaseWithRows();

/** Goes on when a session of this test sleeps. It looks from another database, so no session sees it. */
const sleeps = async (it) =>
  await db.pg.sql('postgres', until(SLEEPS, `'${it.database}'`));

/** Ends every session of this test, and says how many. */
const end = async (it) =>
  await db.pg.sql(
    'postgres',
    `SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = '${it.database}'`,
  );

describe('while the app is in use', { concurrency: 8 }, () => {
  // This change ends only when the entry waits for it.
  test('an entry saved during a change waits, and is stored', async () => {
    const it = await db.prepare(
      `ALTER TABLE codes ADD COLUMN extra int; ${until(WAITS_FOR_A_TABLE)}`,
    );
    const running = it.go();
    await sleeps(it);
    await it.sql(entry('during'));
    const result = await running;
    assert.equal(result.status, 0, result.output);
    assert.equal(
      await it.sql("SELECT count(*) FROM finance_entries WHERE id = 'during'"),
      '1',
    );
  });

  // The app holds one table and wants a second one. The change waits for the
  // first without holding the second, so both go through.
  test('an entry that is being saved goes first', async () => {
    const it = await db.prepare('ALTER TABLE codes ADD COLUMN extra int;');
    const saving = it.sql(
      `BEGIN; ${entry('before')} ${until(SLEEPS)} UPDATE codes SET note = 'x'; COMMIT;`,
    );
    await sleeps(it);
    const result = await it.go();
    assert.equal(result.status, 0, result.output);
    await saving;
    assert.equal(
      await it.sql(
        "SELECT (SELECT count(*) FROM finance_entries WHERE id = 'before'), (SELECT count(*) FROM codes WHERE note = 'x')",
      ),
      '1|2',
    );
  });

  test('a table that stays busy stops the change', async () => {
    const it = await db.prepare('ALTER TABLE codes ADD COLUMN extra int;');
    const reading = it.sql(
      'BEGIN; SELECT count(*) FROM finance_entries; SELECT pg_sleep(120);',
    );
    await sleeps(it);
    const result = await it.go({ BUSY_SECONDS: 2 });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^ {2}undone: .*in use.*55P03/m);
    assert.equal(await it.content(), db.untouched);
    await Promise.all([assert.rejects(reading), end(it)]);
  });

  test('a file that takes too long is undone, because the app waits for it', async () => {
    const it = await db.prepare('DELETE FROM codes; SELECT pg_sleep(20);');
    const result = await it.go({ FILE_SECONDS: 2 });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^ {2}undone: .*too long.*57014/m);
    assert.equal(await it.content(), db.untouched);
  });

  // The first file goes on when the second one is edited.
  test('the list has the text that ran, also when somebody edits a file meanwhile', async () => {
    const it = await db.prepare({
      '20990101_first.sql': until("query LIKE '%edited%'"),
      '20990102_second.sql': 'CREATE TABLE before_the_edit (id int);',
    });
    const running = it.go();
    await sleeps(it);
    const file = `/${it.database}/20990102_second.sql`;
    await db.pg.sh(`cp ${file} /tmp/old.sql && echo 'SELECT 1;' > ${file}`);
    await it.sql('SELECT pg_sleep(1) AS edited');
    const result = await running;
    assert.equal(result.status, 0, result.output);
    assert.notEqual(
      await it.sql("SELECT to_regclass('public.before_the_edit')"),
      '',
    );
    await db.pg.sh(`mv /tmp/old.sql ${file}`);
    assert.equal((await it.go()).stdout.trim(), 'nothing new');
  });

  // When the computer that runs the change is gone, nobody ends the connection.
  test('a change that nobody goes on with ends by itself', async () => {
    const it = await db.prepare(
      "CREATE TABLE seen AS SELECT current_setting('idle_in_transaction_session_timeout') AS t;",
    );
    assert.equal((await it.go()).status, 0);
    assert.equal(await it.sql('SELECT t FROM seen'), '10s');
  });

  test('a connection that ends during a change leaves nothing behind', async () => {
    const it = await db.prepare('DELETE FROM codes; SELECT pg_sleep(20);');
    const running = it.go();
    await sleeps(it);
    assert.equal(await end(it), '1');
    const result = await running;
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^ {2}undone: no connection/m);
    assert.equal(await it.content(), db.untouched);
  });
});
