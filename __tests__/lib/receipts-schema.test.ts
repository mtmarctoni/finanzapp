import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');

// db/init.sql and db/schema.sql used to repeat this SQL and were checked for
// agreement here. Both are gone: the migrations are the only schema source.
const SQL_FILES = ['db/migrations/20260926_add_receipt_ingestion.sql'];

describe('receipt ingestion schema', () => {
  it.each(SQL_FILES)('%s declares merchants and is safe to re-run', (file) => {
    const sql = read(file);
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS merchants');
    expect(sql).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS merchants_user_normalized_name_idx',
    );
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS merchants_user_id_idx');
  });

  it.each(SQL_FILES)(
    '%s creates both receipt indexes on finance_entries',
    (file) => {
      const sql = read(file);
      expect(sql).toContain('ON finance_entries (user_id, content_hash)');
      expect(sql).toContain('ON finance_entries (user_id, origen, fecha DESC)');
    },
  );

  it.each(SQL_FILES)(
    '%s scopes the content-hash index to non-NULL hashes',
    (file) => {
      // Partial, so every manual entry (NULL hash) stays unaffected and two
      // users' identical screenshots both save.
      const sql = read(file);
      const start = sql.indexOf('finance_entries_user_content_hash_idx');
      expect(start).toBeGreaterThan(-1);
      expect(sql.slice(start, start + 200)).toContain(
        'WHERE content_hash IS NOT NULL',
      );
    },
  );
});
