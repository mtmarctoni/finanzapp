// The database that the tests of run.sh change: ours, with invented rows and a
// few tables with kinds of columns that ours do not have.
import assert from 'node:assert/strict';
import { after, before } from 'node:test';

import { startPostgres, stopPostgres } from './postgres.mjs';

/** The file that a test adds. */
export const NEW = '20990101_new.sql';

/** Rows of an invented person, and tables with kinds of columns that ours do not have. */
const ROWS = `
  INSERT INTO users (id, name, email) VALUES ('u', 'Test', 'test@example.com');
  INSERT INTO finance_entries (id, fecha, tipo, accion, que, plataforma_pago, cantidad, user_id, tags, detalle1, detalle2)
  SELECT 'e' || i, timestamptz '2026-01-01' + i * interval '1 hour', 'Comida', 'Gasto', 'Mercadona', 'Tarjeta', i / 100.0, 'u',
         CASE WHEN i % 2 = 0 THEN ARRAY['a', 'b'] ELSE '{}' END, NULLIF('nota ' || i % 7, 'nota 0'), 'x'
    FROM generate_series(1, 5000) i;
  UPDATE finance_entries SET cantidad = 5.005 WHERE id = 'e500';
  INSERT INTO recurring_records (name, amount, frequency, user_id, dia)
  SELECT 'r' || i, i, 'monthly', 'u', i FROM generate_series(1, 25) i;
  CREATE TABLE codes (id int PRIMARY KEY, code text NOT NULL, note text);
  INSERT INTO codes VALUES (1, '007'), (2, '42');
  CREATE TYPE size AS ENUM ('small', 'big');
  CREATE TABLE kinds (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, sum char(64) NOT NULL,
                      a json, b jsonb, c text[], d date, e uuid, f boolean, g size);
  INSERT INTO kinds (sum, a, b, c, d, e, f, g)
  SELECT repeat(i::text, 8), '{"x": 1.0}', '{"x": 1.0}', ARRAY['a', NULL], '2026-12-26', gen_random_uuid(), NULL, 'small'
    FROM generate_series(1, 8) i;
  CREATE TABLE empty_one (id int);
`;

/**
 * One line for each table: a sum over all rows, so that nothing can change unseen.
 * And the counter, because Postgres does not undo every change of one.
 */
const CONTENT = `
  SELECT string_agg(line, ' ' ORDER BY line) FROM (
    SELECT 'entries ' || md5(string_agg(t::text, '|' ORDER BY id)) AS line FROM finance_entries t
    UNION ALL SELECT 'recurring ' || md5(string_agg(t::text, '|' ORDER BY id)) FROM recurring_records t
    UNION ALL SELECT 'codes ' || md5(string_agg(t::text, '|' ORDER BY id)) FROM codes t
    UNION ALL SELECT 'kinds ' || md5(string_agg(t::text, '|' ORDER BY id)) FROM kinds t
    UNION ALL SELECT 'list ' || string_agg(name, ' ' ORDER BY name) FROM schema_migrations
    UNION ALL SELECT format('counter %s %s', last_value, is_called) FROM kinds_id_seq
  ) x;`;

/** The report has this line. Spaces do not count, so the columns may move. */
export const has = ({ output }, line) =>
  output
    .split('\n')
    .map((l) => l.trim().replace(/\s+/g, ' '))
    .includes(line);

async function startCases(more) {
  const pg = await startPostgres();
  const run = async (database, env = {}, mode = '') =>
    await pg.sh(`bash /change/run.sh ${mode}`, {
      env: { DATABASE_URL: pg.url(database), ...env },
    });

  await pg.create('base');
  const built = await run('base', { MIGRATIONS: '/migrations' });
  assert.equal(built.status, 0, built.output);
  await pg.sql('base', ROWS + more);
  const untouched = await pg.sql('base', CONTENT);
  let count = 0;

  /** A copy of the database with rows, and a folder with these new files. */
  async function prepare(files, template = 'base') {
    count += 1;
    const database = `t${count}`;
    await pg.create(database, template);
    await pg.folder(
      `/${database}`,
      typeof files === 'string' ? { [NEW]: files } : files,
    );
    return {
      database,
      go: async (env = {}, mode = '') =>
        await run(database, { MIGRATIONS: `/${database}`, ...env }, mode),
      sql: async (text) => await pg.sql(database, text),
      /** One line for each table, the same as long as no row changed. */
      content: async () => await pg.sql(database, CONTENT),
    };
  }

  async function change(files, env) {
    const it = await prepare(files);
    return { ...it, ...(await it.go(env)) };
  }

  return {
    pg,
    run,
    prepare,
    change,
    untouched,
    /** The files run, and the report has these lines. */
    async passes(files, ...lines) {
      const result = await change(files);
      assert.equal(result.status, 0, result.output);
      for (const line of lines) assert.ok(has(result, line), result.output);
      return result;
    },
    /** The files are stopped, and every row is as before. */
    async stops(files, ...lines) {
      const result = await change(files);
      assert.equal(result.status, 1, result.output);
      for (const line of lines) assert.ok(has(result, line), result.output);
      assert.equal(await result.content(), untouched);
      return result;
    },
  };
}

/** Makes the database before the tests of a file, and removes it after them. */
export function databaseWithRows(more = '') {
  const db = {};
  before(async () => {
    Object.assign(db, await startCases(more));
  });
  after(stopPostgres);
  return db;
}
