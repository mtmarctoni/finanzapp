import { PENDING_ORIGEN_PATTERN } from '@/lib/captures/origen';
import { withClient, withPool, type Queryable } from '@/lib/db';
import type { AgentAuthor, Author } from '@/lib/entries/author';
import { parseDato } from '@/lib/entries/dato';
import { keptText } from '@/lib/entries/kept-text';
import { withPaymentCounts, withRecurring } from '@/lib/entries/payments';
import { normalizeTags } from '@/lib/entries/tags';
import { followEntry, type ChangedEntry } from '@/lib/recurring/follow';
import { foldSql, searchWords, type TagMatch } from '@/lib/search-text';
import { escapeLikePattern, shouldSplitTransaction } from '@/lib/utils';
import type { PaymentCount } from '@/types/finance';

/**
 * Database access for the `finance_entries` table.
 *
 * This module is intentionally *not* marked with the `"use server"`
 * directive. It is plain async TypeScript that runs only on the server
 * (it imports `@vercel/postgres`). The server-action surface that
 * client components call into lives in `lib/actions.ts`, which simply
 * forwards to the functions exported here.
 *
 * Why split? `lib/actions.ts` had grown into a 415-line file mixing
 * user CRUD, entry CRUD, query building, and pagination together,
 * making it the single largest lib module in the codebase. The
 * "use server" directive also prevents extracting helpers (every
 * export must be async). Pulling the SQL into a normal module makes
 * it possible to reuse, test, and reason about each operation.
 *
 * No other file writes `finance_entries` or `entry_changes`
 * (`__tests__/lib/entries-one-writer.test.ts`). Every write asks for its
 * author and stores the entry and its line in one statement, so both are
 * stored or neither.
 */

export interface EntryFilter {
  search?: string;
  accion?: string;
  tipo?: string;
  que?: string;
  minAmount?: number;
  maxAmount?: number;
  from?: string;
  to?: string;
  /** Only entries carrying these exact tags. */
  tags?: string[];
  /** 'all' (default): every tag; 'any': at least one. */
  tagMatch?: TagMatch;
  page: number;
  itemsPerPage: number;
  sortBy?: string;
  sortOrder?: string;
}

export interface Entry {
  id: string;
  fecha: string;
  tipo: string;
  accion: string;
  que: string;
  plataforma_pago: string;
  cantidad: number;
  detalle1?: string;
  detalle2?: string;
  quien?: string;
  tags: string[];
  /** Postgres NUMERIC arrives as a string. */
  dato_valor: number | string | null;
  dato_unidad: string | null;
  /** Payment count, when the entry belongs to a counted recurring record. */
  pago?: PaymentCount | null;
  /** The payment of Recurrentes that it belongs to, in the list of Registros. */
  recurrente?: { id: string; texto: string } | null;
}

export interface PaginatedEntries {
  entries: Entry[];
  total: number;
  totalPages: number;
}

export interface EntryInput {
  fecha: string;
  tipo: string;
  accion: string;
  que: string;
  plataforma_pago: string;
  cantidad: number;
  detalle1?: string;
  detalle2?: string;
  quien?: string;
  /**
   * Free-form labels. Omitted on an update, the stored tags stay; `[]`
   * clears them.
   */
  tags?: string[];
  /**
   * A measured number and its unit, stored only as a pair. Both omitted on an
   * update, the stored dato stays; `null`s clear it.
   */
  dato_valor?: number | null;
  dato_unidad?: string | null;
  /**
   * Receipt provenance. Every field is optional and every existing caller
   * omits them: a manual entry has no merchant, no hash, and an `origen` of
   * 'manual'.
   */
  merchant_id?: string;
  content_hash?: string;
  origen?: string;
  confianza?: number;
}

const ALLOWED_SORT_FIELDS = new Set([
  'fecha',
  'accion',
  'que',
  'tipo',
  'plataforma_pago',
  'cantidad',
  'quien',
]);

function resolveSort(
  sortBy: string | undefined,
  sortOrder: string | undefined,
): { sortField: string; sortDirection: 'ASC' | 'DESC' } {
  const sortField =
    sortBy && ALLOWED_SORT_FIELDS.has(String(sortBy))
      ? String(sortBy)
      : 'fecha';
  const sortDirection =
    String(sortOrder ?? '').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  return { sortField, sortDirection };
}

interface FilterCompilation {
  whereStatement: string;
  params: (string | number | string[])[];
}

/** The text columns the search box looks in, tag text included. */
const SEARCH_COLUMNS = [
  'accion',
  'que',
  'tipo',
  'plataforma_pago',
  'detalle1',
  'detalle2',
  'quien',
  "array_to_string(tags, ' ')",
];

/**
 * Compile a user-controlled filter into a parameterized WHERE clause.
 * The user_id predicate is appended unconditionally so callers cannot
 * forget the per-user scope.
 */
function compileFilter(
  filter: Omit<EntryFilter, 'page' | 'itemsPerPage' | 'sortBy' | 'sortOrder'>,
  userId: string,
): FilterCompilation {
  const whereClauses: string[] = [];
  const params: (string | number | string[])[] = [];
  let paramIndex = 1;

  // One condition per word: the word appears in at least one column.
  for (const word of searchWords(filter.search)) {
    const index = paramIndex;
    whereClauses.push(
      `(${SEARCH_COLUMNS.map((column) => `${foldSql(column)} LIKE $${index}`).join(' OR ')})`,
    );
    params.push(`%${escapeLikePattern(word)}%`);
    paramIndex++;
  }

  if (filter.accion && filter.accion !== 'todos') {
    whereClauses.push(`accion = $${paramIndex}`);
    params.push(filter.accion);
    paramIndex++;
  }

  if (filter.tipo && filter.tipo !== 'todos') {
    whereClauses.push(`tipo = $${paramIndex}`);
    params.push(filter.tipo);
    paramIndex++;
  }

  if (filter.que && filter.que !== 'todos') {
    whereClauses.push(`que = $${paramIndex}`);
    params.push(filter.que);
    paramIndex++;
  }

  if (typeof filter.minAmount === 'number') {
    whereClauses.push(`cantidad >= $${paramIndex}`);
    params.push(filter.minAmount);
    paramIndex++;
  }

  if (typeof filter.maxAmount === 'number') {
    whereClauses.push(`cantidad <= $${paramIndex}`);
    params.push(filter.maxAmount);
    paramIndex++;
  }

  if (filter.tags && filter.tags.length > 0) {
    // Both operators use the GIN index on tags.
    const operator = filter.tagMatch === 'any' ? '&&' : '@>';
    whereClauses.push(`tags ${operator} $${paramIndex}::text[]`);
    params.push(filter.tags);
    paramIndex++;
  }

  if (filter.from) {
    whereClauses.push(
      `fecha >= ($${paramIndex} || 'T00:00:00.000')::timestamptz`,
    );
    params.push(filter.from);
    paramIndex++;
  }

  if (filter.to) {
    whereClauses.push(
      `fecha <= ($${paramIndex} || 'T23:59:59.999')::timestamptz`,
    );
    params.push(filter.to);
    paramIndex++;
  }

  whereClauses.push(`user_id = $${paramIndex}`);
  params.push(userId);

  return {
    whereStatement:
      whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '',
    params,
  };
}

export async function findEntries(
  filters: EntryFilter,
  userId: string,
): Promise<PaginatedEntries> {
  const {
    search,
    accion,
    tipo,
    que,
    minAmount,
    maxAmount,
    from,
    to,
    tags,
    tagMatch,
    page,
    itemsPerPage,
    sortBy,
    sortOrder,
  } = filters;
  const { whereStatement, params } = compileFilter(
    {
      search,
      accion,
      tipo,
      que,
      minAmount,
      maxAmount,
      from,
      to,
      tags,
      tagMatch,
    },
    userId,
  );
  const { sortField, sortDirection } = resolveSort(sortBy, sortOrder);
  const offset = (page - 1) * itemsPerPage;

  return await withPool(async (pool) => {
    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS count FROM finance_entries ${whereStatement}`,
      params,
    );
    const total: number = countResult.rows[0]?.count ?? 0;

    const entriesResult = await pool.query(
      `SELECT id, fecha, tipo, accion, que, plataforma_pago, cantidad,
              detalle1, detalle2, quien, tags, dato_valor, dato_unidad,
              user_id
         FROM finance_entries
         ${whereStatement}
         ORDER BY ${sortField} ${sortDirection}
         LIMIT $${params.length + 1}
         OFFSET $${params.length + 2}`,
      [...params, itemsPerPage, offset],
    );

    const counted = await withPaymentCounts(
      entriesResult.rows as Entry[],
      userId,
      pool,
    );
    return {
      entries: await withRecurring(counted, userId, pool),
      total,
      totalPages: Math.ceil((total || 0) / itemsPerPage),
    };
  });
}

export async function exportEntries(
  filter: {
    search?: string;
    accion?: string;
    from?: string;
    to?: string;
    tags?: string[];
    tagMatch?: TagMatch;
  },
  userId: string,
): Promise<Entry[]> {
  const { whereStatement, params } = compileFilter(
    {
      search: filter.search ?? '',
      accion: filter.accion ?? '',
      from: filter.from ?? '',
      to: filter.to ?? '',
      tags: filter.tags ?? [],
      tagMatch: filter.tagMatch,
    },
    userId,
  );

  return await withClient(async (client) => {
    const result = await client.query(
      `SELECT * FROM finance_entries
         ${whereStatement}
         ORDER BY fecha DESC`,
      params,
    );
    return result.rows as Entry[];
  });
}

/**
 * Every distinct tag on the user's entries and recurring records, most used
 * first. Runs on `db` when given, so it can share a caller's transaction.
 */
export async function listUserTags(
  userId: string,
  db?: Queryable,
): Promise<string[]> {
  const run = async (executor: Queryable) => {
    const result = await executor.query(
      `SELECT tag
         FROM (
           SELECT unnest(tags) AS tag FROM finance_entries WHERE user_id = $1
           UNION ALL
           SELECT unnest(tags) AS tag FROM recurring_records WHERE user_id = $1
         ) AS all_tags
        GROUP BY tag
        ORDER BY COUNT(*) DESC, tag ASC`,
      [userId],
    );
    return (result.rows as { tag: string }[]).map((row) => row.tag);
  };
  return db ? await run(db) : await withPool(run);
}

/**
 * Every distinct tag on the user's entries only, most used first, then
 * alphabetical. The tag filter offers these, so each one matches a record.
 */
export async function listEntryTags(userId: string): Promise<string[]> {
  return await withPool(async (pool) => {
    const result = await pool.query(
      `SELECT tag
         FROM (
           SELECT unnest(tags) AS tag FROM finance_entries WHERE user_id = $1
         ) AS entry_tags
        GROUP BY tag
        ORDER BY COUNT(*) DESC, tag ASC`,
      [userId],
    );
    return (result.rows as { tag: string }[]).map((row) => row.tag);
  });
}

/**
 * The tags to store: cleaned, and spelled the way the user already spells
 * them. The lookup runs only when there is a tag to match, so an entry
 * without tags stays a single statement.
 */
async function resolveTags(
  tags: readonly string[] | undefined,
  userId: string,
  executor: Queryable,
): Promise<string[]> {
  const cleaned = normalizeTags(tags);
  if (cleaned.length === 0) return [];
  return normalizeTags(cleaned, await listUserTags(userId, executor));
}

/** The dato to store: value and unit both set, or both null. */
function resolveDato(data: EntryInput): [number | null, string | null] {
  const dato = parseDato(data.dato_valor, data.dato_unidad);
  return dato ? [dato.dato_valor, dato.dato_unidad] : [null, null];
}

/** The four columns of a line that say who wrote it, and what an agent sent. */
function authorValues(author: Author): (string | null)[] {
  const key = 'key' in author ? author.key : null;
  return [
    author.via,
    key?.name ?? null,
    key?.id ?? null,
    author.via === 'agent' ? keptText(author.sent) : null,
  ];
}

/**
 * The amount to store: whole cents, or half a cent for the owner's half of a
 * shared payment. The column takes any number of decimals, and the assistant
 * or another tool can send a third of 100 €.
 */
function storedAmount(
  row: Pick<EntryRow, 'cantidad' | 'plataforma_pago' | 'accion'> & {
    detalle1?: string | null;
  },
): number {
  // A missing amount stays missing, and the database refuses the entry.
  if (!Number.isFinite(row.cantidad)) return row.cantidad;
  const steps = shouldSplitTransaction(
    row.plataforma_pago,
    row.detalle1,
    row.accion,
  )
    ? 200
    : 100;
  return Math.round(row.cantidad * steps) / steps;
}

/** The columns of a new entry. All but the amount are stored as they are. */
export interface EntryRow {
  fecha: string;
  tipo: string;
  accion: string;
  que: string;
  plataforma_pago: string;
  cantidad: number;
  detalle1: string | null;
  detalle2: string | null;
  quien: string;
  tags: string[];
  dato_valor: number | null;
  dato_unidad: string | null;
  merchant_id?: string | null;
  content_hash?: string | null;
  origen?: string;
  confianza?: number | null;
}

/**
 * Store new entries, all of them or none, and give them back in the order
 * they came.
 */
export async function insertEntryRows(
  rows: readonly EntryRow[],
  userId: string,
  author: Author,
  db?: Queryable,
): Promise<Entry[]> {
  if (rows.length === 0) return [];
  // $1 is the user, $2 to $5 the author.
  const params: unknown[] = [userId, ...authorValues(author)];
  const bind = (value: unknown) => `$${params.push(value)}`;
  const ids = rows.map(() => crypto.randomUUID());
  const values = rows.map(
    (row, index) => `(
         ${bind(ids[index])}, ${bind(row.fecha)}::timestamptz,
         ${bind(row.tipo)}, ${bind(row.accion)}, ${bind(row.que)},
         ${bind(row.plataforma_pago)}, ${bind(storedAmount(row))},
         ${bind(row.detalle1)}, ${bind(row.detalle2)}, ${bind(row.quien)}, $1,
         ${bind(row.merchant_id ?? null)}, ${bind(row.content_hash ?? null)},
         ${bind(row.origen ?? 'manual')},
         ${bind(row.confianza ?? null)}::numeric,
         ${bind(row.tags)}::text[], ${bind(row.dato_valor)}::numeric,
         ${bind(row.dato_unidad)}
       )`,
  );
  const run = async (executor: Queryable) =>
    await executor.query(
      `WITH entry AS (
         INSERT INTO finance_entries (
           id, fecha, tipo, accion, que, plataforma_pago, cantidad,
           detalle1, detalle2, quien, user_id,
           merchant_id, content_hash, origen, confianza,
           tags, dato_valor, dato_unidad
         ) VALUES ${values.join(', ')}
         RETURNING *
       ), line AS (
         INSERT INTO entry_changes (
           user_id, entry_id, action, via, actor_name, api_key_id, after, sent
         )
         SELECT user_id, id, 'created', $2, $3, $4::uuid,
                to_jsonb(entry) - 'updated_at', $5
           FROM entry
       )
       SELECT id, fecha, tipo, accion, que, plataforma_pago, cantidad,
              detalle1, detalle2, quien, tags, dato_valor, dato_unidad
         FROM entry`,
      params,
    );
  // Inside the caller's transaction when given one, else on its own client.
  const result = db ? await run(db) : await withClient(run);
  // SQL promises no order for them.
  return (result.rows as Entry[]).toSorted(
    (a, b) => ids.indexOf(a.id) - ids.indexOf(b.id),
  );
}

export async function insertEntry(
  data: EntryInput,
  userId: string,
  author: Author,
  db?: Queryable,
): Promise<string> {
  const [datoValor, datoUnidad] = resolveDato(data);
  const run = async (executor: Queryable) => {
    const row: EntryRow = {
      fecha: data.fecha,
      tipo: data.tipo,
      accion: data.accion,
      que: data.que,
      plataforma_pago: data.plataforma_pago,
      cantidad: data.cantidad,
      /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must be stored as NULL, not '' */
      detalle1: data.detalle1 || null,
      /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must be stored as NULL, not '' */
      detalle2: data.detalle2 || null,
      /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must fall back to 'Yo', not be stored as '' */
      quien: data.quien || 'Yo',
      /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must become NULL; '' is not a valid UUID */
      merchant_id: data.merchant_id || null,
      /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must become NULL; '' would never match the unique index */
      content_hash: data.content_hash || null,
      /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an absent origen is a manual entry, not an empty one */
      origen: data.origen || 'manual',
      confianza: data.confianza ?? null,
      tags: await resolveTags(data.tags, userId, executor),
      dato_valor: datoValor,
      dato_unidad: datoUnidad,
    };
    const [entry] = await insertEntryRows([row], userId, author, executor);
    return entry.id;
  };
  return db ? await run(db) : await withClient(run);
}

/**
 * Copy an entry of this user into a new one, which starts as a manual entry.
 * Gives back the whole new row, or null when there is no such entry.
 */
export async function duplicateEntryById(
  entryId: string,
  userId: string,
  author: Author,
): Promise<Entry | null> {
  return await withClient(async (client) => {
    const result = await client.query(
      `WITH entry AS (
         INSERT INTO finance_entries (
           id, fecha, tipo, accion, que, plataforma_pago, cantidad,
           detalle1, detalle2, quien, tags, dato_valor, dato_unidad, user_id
         )
         SELECT $3, fecha, tipo, accion, que, plataforma_pago, cantidad,
                NULLIF(detalle1, ''), NULLIF(detalle2, ''),
                COALESCE(NULLIF(quien, ''), 'Yo'),
                tags, dato_valor, dato_unidad, user_id
           FROM finance_entries
          WHERE id = $1 AND user_id = $2
         RETURNING *
       ), line AS (
         INSERT INTO entry_changes (
           user_id, entry_id, action, via, actor_name, api_key_id, after, sent
         )
         SELECT user_id, id, 'created', $4, $5, $6::uuid,
                to_jsonb(entry) - 'updated_at', $7
           FROM entry
       )
       SELECT * FROM entry`,
      [entryId, userId, crypto.randomUUID(), ...authorValues(author)],
    );
    return (result.rows as Entry[]).at(0) ?? null;
  });
}

/**
 * Postgres `unique_violation` (SQLSTATE 23505).
 *
 * `@vercel/postgres` rethrows the driver's error object untouched, so `code`
 * is on it. Duck-typed rather than imported as a driver type because the
 * repository layer is not supposed to depend on the driver.
 */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  );
}

/**
 * Change one entry of a user and note it. `conditions` and `assignments` are
 * SQL; `b` is the entry before. Returns the entry before and after, or null when
 * there is no such entry. No line when nothing of it changes, and `confirmed`
 * when only `origen` does: the owner looked at an entry that waited, and it was
 * right.
 *
 * `FOR UPDATE` first: of two changes at once, the second reads what the first
 * one stored, so its line starts there.
 */
async function changeEntry(
  executor: Queryable,
  change: {
    entryId: string;
    userId: string;
    conditions?: string;
    assignments: readonly string[];
    /** From $3 on. */
    params: readonly unknown[];
  },
  author: Author,
): Promise<{ old: ChangedEntry; new: ChangedEntry } | null> {
  const params = [change.entryId, change.userId, ...change.params];
  // What an agent sends is kept only for an entry that it saves.
  const [via, name, keyId] = authorValues(author)
    .slice(0, 3)
    .map((value) => `$${params.push(value)}`);
  const result = await executor.query(
    `WITH before AS (
       SELECT * FROM finance_entries
        WHERE id = $1 AND user_id = $2 ${change.conditions ?? ''}
          FOR UPDATE
     ), after AS (
       UPDATE finance_entries f
          SET ${change.assignments.join(', ')},
              updated_at = now()
         FROM before b
        WHERE f.id = b.id
       RETURNING f.*
     ), pair AS (
       SELECT a.user_id, a.id,
              to_jsonb(b) - 'updated_at' AS old,
              to_jsonb(a) - 'updated_at' AS new
         FROM before b JOIN after a USING (id)
     ), line AS (
       INSERT INTO entry_changes (
         user_id, entry_id, action, via, actor_name, api_key_id, before, after
       )
       SELECT user_id, id,
              CASE WHEN old - 'origen' = new - 'origen'
                   THEN 'confirmed' ELSE 'changed' END,
              ${via}, ${name}, ${keyId}::uuid, old, new
         FROM pair
        WHERE old IS DISTINCT FROM new
     )
     SELECT old, new FROM pair`,
    params,
  );
  return (
    (result.rows as { old: ChangedEntry; new: ChangedEntry }[]).at(0) ?? null
  );
}

/**
 * Save the edit form. Editing an entry that waits for the owner is the owner
 * reviewing it: it stops waiting, unless its euros are still not known (0 €).
 *
 * In one transaction, because the payment of Recurrentes that this entry belongs
 * to takes its new amount: both are stored or neither.
 */
export async function updateEntryById(
  entryId: string,
  data: EntryInput,
  userId: string,
  author: Author,
): Promise<void> {
  await withClient(async (client) => {
    await client.query('BEGIN');
    try {
      const params: unknown[] = [];
      // $1 and $2 are the entry and the user.
      const bind = (value: unknown) => `$${params.push(value) + 2}`;
      const cantidad = `${bind(storedAmount(data))}::numeric`;
      const assignments = [
        `fecha = ${bind(data.fecha)}::timestamptz`,
        `tipo = ${bind(data.tipo)}`,
        `accion = ${bind(data.accion)}`,
        `que = ${bind(data.que)}`,
        `plataforma_pago = ${bind(data.plataforma_pago)}`,
        `cantidad = ${cantidad}`,
        /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must be stored as NULL, not '' */
        `detalle1 = ${bind(data.detalle1 || null)}`,
        /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must be stored as NULL, not '' */
        `detalle2 = ${bind(data.detalle2 || null)}`,
        /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must fall back to 'Yo', not be stored as '' */
        `quien = ${bind(data.quien || 'Yo')}`,
        `origen = CASE
                    WHEN b.origen LIKE ${bind(PENDING_ORIGEN_PATTERN)}
                         AND ${cantidad} > 0
                    THEN split_part(b.origen, '_revisar', 1)
                    ELSE b.origen END`,
      ];

      // Left out of the input, the stored tags and dato stay as they are.
      if (data.tags !== undefined) {
        const tags = await resolveTags(data.tags, userId, client);
        assignments.push(`tags = ${bind(tags)}::text[]`);
      }
      if (data.dato_valor !== undefined || data.dato_unidad !== undefined) {
        const [datoValor, datoUnidad] = resolveDato(data);
        assignments.push(
          `dato_valor = ${bind(datoValor)}::numeric`,
          `dato_unidad = ${bind(datoUnidad)}`,
        );
      }

      const pair = await changeEntry(
        client,
        { entryId, userId, assignments, params },
        author,
      );
      if (pair) await followEntry(pair.old, pair.new, userId, client);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  });
}

export async function deleteEntryById(
  entryId: string,
  userId: string,
  author: Author,
): Promise<void> {
  await deleteEntriesByIds([entryId], userId, author);
}

/** Runs on `db` when given, so it can share a caller's transaction. */
export async function deleteEntriesByIds(
  ids: string[],
  userId: string,
  author: Author,
  db?: Queryable,
): Promise<void> {
  if (ids.length === 0) return;
  const [via, name, keyId] = authorValues(author);
  const run = async (executor: Queryable) => {
    await executor.query(
      `WITH gone AS (
         DELETE FROM finance_entries
          WHERE user_id = $1
            AND id = ANY($2::text[])
         RETURNING *
       ), line AS (
         INSERT INTO entry_changes (
           user_id, entry_id, action, via, actor_name, api_key_id, before
         )
         SELECT user_id, id, 'deleted', $3, $4, $5::uuid,
                to_jsonb(gone) - 'updated_at'
           FROM gone
       )
       SELECT id FROM gone`,
      [userId, ids, via, name, keyId],
    );
  };
  await (db ? run(db) : withClient(run));
}

/**
 * Note a request that an agent made and FinanzApp refused. Not more than 100
 * a day for each key, so that an agent in a loop cannot fill the table.
 */
export async function noteRefusedTry(input: {
  userId: string;
  author: AgentAuthor;
  /** What FinanzApp answered. */
  reason: string;
}): Promise<void> {
  const { userId, author, reason } = input;
  await withClient(async (client) => {
    await client.query(
      `INSERT INTO entry_changes (
         user_id, action, via, actor_name, api_key_id, sent, reason
       )
       SELECT $1, 'refused', $2, $3, $4::uuid, $5, $6
        WHERE (SELECT count(*) FROM entry_changes
                WHERE api_key_id = $4::uuid
                  AND action = 'refused'
                  AND created_at > now() - interval '1 day') < 100`,
      // The answer can repeat a name that the agent sent.
      [userId, ...authorValues(author), keptText(reason)],
    );
  });
}

/**
 * Mark an entry waiting for the owner as confirmed: `captura_revisar...`
 * becomes `captura` and `agente_revisar...` becomes `agente`, which also
 * clears its stored review reasons. From then on it counts as evidence of how
 * the owner files that shop.
 *
 * Returns whether it was confirmed. It is not when there is nothing to
 * promote: not an entry of this user, one already confirmed, or one saved
 * with a zero amount (its euros were not known), which stays
 * pending until the owner enters the euros. One statement, so the check and
 * the change cannot interleave.
 */
export async function promoteCapture(
  entryId: string,
  userId: string,
  author: Author,
): Promise<boolean> {
  const pair = await withClient(
    async (client) =>
      await changeEntry(
        client,
        {
          entryId,
          userId,
          conditions: 'AND origen LIKE $3 AND cantidad > 0',
          assignments: ["origen = split_part(b.origen, '_revisar', 1)"],
          params: [PENDING_ORIGEN_PATTERN],
        },
        author,
      ),
  );
  return pair !== null;
}
