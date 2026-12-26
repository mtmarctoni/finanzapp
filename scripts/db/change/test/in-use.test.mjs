import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { databaseWithRows } from './cases.mjs';

const entry = (id) => `
  INSERT INTO finance_entries (id, fecha, tipo, accion, que, plataforma_pago, cantidad, user_id)
  VALUES ('${id}', now(), 'Comida', 'Gasto', 'Prueba', 'Tarjeta', 1, 'u');`;

const db = databaseWithRows();

describe('while the app is in use', { concurrency: 8 }, () => {
  test('an entry saved during a change waits, and is stored', async () => {
    const it = await db.prepare(
      'ALTER TABLE codes ADD COLUMN extra int; SELECT pg_sleep(3);',
    );
    const running = it.go();
    await sleep(1500);
    const start = Date.now();
    await it.sql(entry('during'));
    assert.ok(Date.now() - start > 500, 'it did not wait');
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
      `BEGIN;${entry('before')} SELECT pg_sleep(3); UPDATE codes SET note = 'x'; COMMIT;`,
    );
    await sleep(1000);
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
      'BEGIN; SELECT count(*) FROM finance_entries; SELECT pg_sleep(5); COMMIT;',
    );
    await sleep(1000);
    const result = await it.go({ BUSY_SECONDS: 2 });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^ {2}undone: .*in use.*55P03/m);
    assert.equal(await it.content(), db.untouched);
    await reading;
  });

  test('a file that takes too long is undone, because the app waits for it', async () => {
    const it = await db.prepare('DELETE FROM codes; SELECT pg_sleep(20);');
    const start = Date.now();
    const result = await it.go({ FILE_SECONDS: 2 });
    assert.ok(Date.now() - start < 10_000, 'it ran on');
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^ {2}undone: .*too long.*57014/m);
    assert.equal(await it.content(), db.untouched);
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
    await sleep(2000);
    const ended = await db.pg.sql(
      'postgres',
      `SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = '${it.database}'`,
    );
    assert.equal(ended, '1');
    const result = await running;
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^ {2}undone: no connection/m);
    assert.equal(await it.content(), db.untouched);
  });
});
