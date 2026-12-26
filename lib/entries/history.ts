import { withPool } from '@/lib/db';
import type { EntryChange, EntryHistory } from '@/types/entry-history';

/** `created_at` comes from the driver as a `Date`. */
type LineRow = Omit<EntryChange, 'created_at'> & { created_at: Date };
/** An entry without lines is one row, with null in every column of a line. */
type Row = { entry_created_at: Date | null } & (LineRow | { id: null });

/**
 * Who created an entry of this user and each change since, oldest line first.
 * Null when the user has no such entry.
 */
export async function readEntryHistory(
  entryId: string,
  userId: string,
): Promise<EntryHistory | null> {
  return await withPool(async (pool) => {
    const result = await pool.query(
      `SELECT e.created_at AS entry_created_at,
              c.id, c.created_at, c.action, c.via, c.actor_name,
              c.before, c.after, c.sent
         FROM finance_entries e
         LEFT JOIN entry_changes c
           ON c.user_id = e.user_id AND c.entry_id = e.id
        WHERE e.id = $1 AND e.user_id = $2
        ORDER BY c.id`,
      [entryId, userId],
    );
    const rows = result.rows as Row[];
    if (rows.length === 0) return null;

    const lines: EntryChange[] = [];
    for (const row of rows) {
      if (row.id === null) continue;
      lines.push({
        id: row.id,
        created_at: row.created_at.toISOString(),
        action: row.action,
        via: row.via,
        actor_name: row.actor_name,
        before: row.before,
        after: row.after,
        sent: row.sent,
      });
    }
    return {
      created_at: rows[0].entry_created_at?.toISOString() ?? null,
      lines,
    };
  });
}
