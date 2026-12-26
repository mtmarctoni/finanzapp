/** @jest-environment node */

/**
 * An entry that is written past `lib/entries/repo.ts` has no line in
 * `entry_changes`, and nobody would notice. So this looks through the code.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const FOLDERS = ['app', 'components', 'config', 'hooks', 'lib', 'types'];
const REPO = 'lib/entries/repo.ts';

const WRITE =
  /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|TRUNCATE|MERGE\s+INTO)\s+(?:TABLE\s+)?(?:ONLY\s+)?(?:"?\w+"?\s*\.\s*)?"?(finance_entries|entry_changes)\b/gi;

/** The writes in a text, such as `UPDATE finance_entries`. */
function writesIn(text: string): string[] {
  return Array.from(
    text.matchAll(WRITE),
    ([, verb, table]) =>
      `${verb.replaceAll(/\s+/g, ' ').toUpperCase()} ${table.toLowerCase()}`,
  );
}

const files = FOLDERS.flatMap((folder) =>
  readdirSync(path.join(ROOT, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(tsx?|mjs)$/.test(name))
    .map((name) => path.posix.join(folder, name.replaceAll('\\', '/'))),
);
const writes = files.flatMap((file) =>
  writesIn(readFileSync(path.join(ROOT, file), 'utf8')).map((write) => ({
    file,
    write,
  })),
);

describe('who writes entries', () => {
  it('only lib/entries/repo.ts writes entries', () => {
    expect([...new Set(writes.map(({ file }) => file))].toSorted()).toEqual([
      REPO,
    ]);
  });

  it('each statement there that writes an entry also stores its line', () => {
    const statements = readFileSync(path.join(ROOT, REPO), 'utf8')
      .split('`')
      .map(writesIn)
      .filter((write) => write.some((it) => it.endsWith('finance_entries')));
    expect(statements).toEqual([
      ['INSERT INTO finance_entries', 'INSERT INTO entry_changes'],
      ['INSERT INTO finance_entries', 'INSERT INTO entry_changes'],
      ['UPDATE finance_entries', 'INSERT INTO entry_changes'],
      ['DELETE FROM finance_entries', 'INSERT INTO entry_changes'],
    ]);
  });

  it('finds what it looks for', () => {
    expect(
      writes.filter(({ file }) => file === REPO).map(({ write }) => write),
    ).toEqual(
      expect.arrayContaining([
        'INSERT INTO finance_entries',
        'UPDATE finance_entries',
        'DELETE FROM finance_entries',
      ]),
    );

    expect(
      [
        'INSERT INTO finance_entries (id) VALUES ($1)',
        'insert into\n          finance_entries (id)',
        'UPDATE finance_entries SET que = $1',
        'UPDATE ONLY public.finance_entries f SET que = $1',
        'DELETE FROM "public"."finance_entries"',
        'delete\n  from entry_changes',
        'TRUNCATE entry_changes',
        'TRUNCATE TABLE ONLY finance_entries',
        'MERGE INTO finance_entries f USING other o ON f.id = o.id',
      ].map(writesIn),
    ).toEqual([
      ['INSERT INTO finance_entries'],
      ['INSERT INTO finance_entries'],
      ['UPDATE finance_entries'],
      ['UPDATE finance_entries'],
      ['DELETE FROM finance_entries'],
      ['DELETE FROM entry_changes'],
      ['TRUNCATE entry_changes'],
      ['TRUNCATE finance_entries'],
      ['MERGE INTO finance_entries'],
    ]);
    expect(writesIn('SELECT * FROM finance_entries FOR UPDATE')).toEqual([]);
  });

  it('nothing changes or deletes a line', () => {
    expect(
      writes.filter(
        ({ write }) =>
          write.endsWith('entry_changes') && !write.startsWith('INSERT'),
      ),
    ).toEqual([]);
  });
});
