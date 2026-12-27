import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { databaseWithRows, NEW } from './cases.mjs';

const REPO = fileURLToPath(new URL('../../../..', import.meta.url));
const PRIVATE = /mercadona|example\.com|secret-word|some-host|postgres:\/\//i;
const db = databaseWithRows('CREATE ROLE reader LOGIN;');
const folders = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true });
});

// The tables with other kinds of columns are not in the files.
const ONLY_OURS = 'DROP TABLE codes, kinds, empty_one; DROP TYPE size;';
// As in production: it can read every table, and nothing else.
const READER = `
  GRANT USAGE ON SCHEMA public TO reader;
  GRANT SELECT ON ALL TABLES IN SCHEMA public TO reader;
  GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO reader;`;

/** "Production", and a copy of the repository with these new files. */
async function production(files = {}, prepare = '') {
  const it = await db.prepare({});
  await it.sql(ONLY_OURS + READER + prepare);
  const folder = mkdtempSync(join(tmpdir(), 'finanzapp-trial-'));
  folders.push(folder);
  for (const path of ['scripts/db/change', 'db/migrations']) {
    cpSync(join(REPO, path), join(folder, path), { recursive: true });
  }
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(folder, 'db/migrations', name), text);
  }
  const rows = async () =>
    await it.sql(
      "SELECT md5(string_agg(t::text, '|' ORDER BY id)) FROM finance_entries t",
    );
  return {
    ...it,
    folder,
    rows,
    /** Run trial.sh as GitHub does. */
    async trial(env = {}, args = []) {
      writeFileSync(join(folder, 'output'), '');
      writeFileSync(join(folder, 'summary'), '');
      const child = spawn(
        'bash',
        [join(folder, 'scripts/db/change/trial.sh'), ...args],
        {
          env: {
            ...process.env,
            DATABASE_URL: `postgres://reader@127.0.0.1:5432/${it.database}`,
            DOCKER_NETWORK: `container:${db.pg.box}`,
            GITHUB_OUTPUT: join(folder, 'output'),
            GITHUB_STEP_SUMMARY: join(folder, 'summary'),
            ...env,
          },
        },
      );
      let output = '';
      child.stdout.on('data', (part) => (output += part));
      child.stderr.on('data', (part) => (output += part));
      const status = await new Promise((resolve) => {
        child.on('close', resolve);
      });
      return {
        status,
        output,
        pid: child.pid,
        page: readFileSync(join(folder, 'summary'), 'utf8'),
        outputs: readFileSync(join(folder, 'output'), 'utf8'),
      };
    },
  };
}

describe('the trial on a copy of production', { concurrency: 4 }, () => {
  test('says so when nothing is new', async () => {
    const it = await production();
    const result = await it.trial();
    assert.equal(result.status, 0, result.output);
    assert.equal(result.outputs, 'new=no\n');
    assert.equal(result.page, 'This version has no database change.\n');
  });

  test('writes the page for a good change, and only reads production', async () => {
    const file = 'ALTER TABLE finance_entries ADD COLUMN nota TEXT;';
    const it = await production({ [NEW]: file });
    const rows = await it.rows();
    const result = await it.trial();
    assert.equal(result.status, 0, result.output);
    assert.equal(result.outputs, 'new=yes\nname=20990101_new\n');
    assert.match(result.page, /^### This version changes the database$/m);
    assert.match(
      result.page,
      /^ {2}Old rows +all kept, none changed, in 11 tables$/m,
    );
    assert.match(result.page, /^ {2}New +column finance_entries\.nota text$/m);
    assert.match(result.page, /^ {2}Structure +the same as the files$/m);
    assert.ok(result.page.includes(file));
    assert.doesNotMatch(result.output, PRIVATE);
    assert.equal(await it.rows(), rows);
    assert.equal((await it.go({}, 'status')).output.includes(NEW), false);
    const left = await db.pg.docker([
      'ps',
      '-aq',
      '--filter',
      `name=finanzapp-trial-${result.pid}`,
    ]);
    assert.equal(left.stdout, '');
  });

  test('refuses a change that loses a row', async () => {
    const it = await production({
      [NEW]: "DELETE FROM finance_entries WHERE id = 'e42';",
    });
    const result = await it.trial();
    assert.equal(result.status, 1);
    assert.equal(result.outputs, '');
    assert.match(result.page, /^### The database change was stopped$/m);
    assert.match(
      result.page,
      /^ {2}Stop +old rows of finance_entries are gone$/m,
    );
  });

  test('refuses when production and the files differ', async () => {
    const it = await production(
      { [NEW]: 'ALTER TABLE users ADD COLUMN nota TEXT;' },
      `CREATE INDEX lost ON users (name); ALTER TABLE users ALTER COLUMN name DROP NOT NULL;
       ALTER TABLE users ADD CONSTRAINT other_name CHECK (name <> 'secret-word');`,
    );
    const result = await it.trial();
    assert.equal(result.status, 1);
    assert.equal(result.outputs, '');
    assert.match(result.page, /only in production: index users\.lost$/m);
    assert.match(result.page, /only in production: rule users\.other_name$/m);
    assert.doesNotMatch(result.output, PRIVATE);
    assert.match(
      result.page,
      /only in production: column users\.name character varying\(255\)$/m,
    );
    assert.match(
      result.page,
      /only in the files: {2}column users\.name character varying\(255\) not null$/m,
    );
    const whole = await it.trial({ SHOW_ERRORS: 'yes' });
    assert.match(whole.output, /rule users\.other_name.*secret-word/);
  });

  test('sees one other character in a type or a rule', async () => {
    const ran = `CREATE TYPE size AS ENUM ('a, b', 'c');
      ALTER TABLE users ADD CONSTRAINT dot CHECK (name <> 'x'),
                        ADD CONSTRAINT tab CHECK (name <> 'a b');`;
    const sum = createHash('sha256').update(ran).digest('hex');
    const it = await production(
      { '20990100_ran.sql': ran, [NEW]: 'SELECT 1;' },
      `CREATE TYPE size AS ENUM ('a', 'b, c');
       ALTER TABLE users ADD CONSTRAINT dot CHECK (name <> 'public.x'),
                         ADD CONSTRAINT tab CHECK (name <> E'a\\tb');
       INSERT INTO schema_migrations (name, checksum) VALUES ('20990100_ran.sql', '${sum}');`,
    );
    const result = await it.trial();
    assert.equal(result.status, 1);
    for (const part of ['type size', 'rule users.dot', 'rule users.tab']) {
      assert.ok(
        result.page.includes(`only in production: ${part}\n`),
        result.page,
      );
    }
  });

  test('refuses a file that changed after it ran', async () => {
    const it = await production({
      '20250420_add_quien_field.sql': 'SELECT 1;',
    });
    const result = await it.trial();
    assert.equal(result.status, 1);
    assert.match(result.page, /^STOP: 20250420_add_quien_field\.sql changed/m);
  });

  test('refuses when a table cannot be read, and never skips it', async () => {
    const it = await production(
      { [NEW]: 'SELECT 1;' },
      'REVOKE SELECT ON recurring_records FROM reader;',
    );
    const result = await it.trial();
    assert.equal(result.status, 1);
    assert.match(result.page, /^STOP: production could not be copied$/m);
    assert.doesNotMatch(result.output, /recurring_records/);
  });

  test('shows no address when production does not answer', async () => {
    const it = await production({ [NEW]: 'SELECT 1;' });
    const result = await it.trial({
      DATABASE_URL: 'postgres://reader:secret-word@some-host.invalid:5432/x',
    });
    assert.equal(result.status, 1);
    assert.match(result.page, /^STOP: no connection/m);
    assert.doesNotMatch(result.output, PRIVATE);
  });

  test('takes a copy that is already there, and shows the whole error', async () => {
    const it = await production({
      [NEW]:
        'ALTER TABLE finance_entries ALTER COLUMN que TYPE int USING que::int;',
    });
    const dump = await db.pg.sh(
      `pg_dump -U postgres -Fc ${it.database} | base64`,
    );
    const path = join(it.folder, 'copy.dump');
    writeFileSync(path, Buffer.from(dump.stdout, 'base64'));
    const result = await it.trial({ DATABASE_URL: '', SHOW_ERRORS: 'yes' }, [
      path,
    ]);
    assert.equal(result.status, 1);
    assert.match(result.output, /22P02.*Mercadona/);
  });
});
