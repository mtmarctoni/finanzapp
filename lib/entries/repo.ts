import { v4 as uuidv4 } from 'uuid';

import { PENDING_ORIGEN_PATTERN } from '@/lib/captures/origen';
import { withClient, withPool, type Queryable } from '@/lib/db';
import { parseDato } from '@/lib/entries/dato';
import { withPaymentCounts } from '@/lib/entries/payments';
import { normalizeTags } from '@/lib/entries/tags';
import { foldSql, searchWords, type TagMatch } from '@/lib/search-text';
import { escapeLikePattern } from '@/lib/utils';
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

    return {
      entries: await withPaymentCounts(
        entriesResult.rows as Entry[],
        userId,
        pool,
      ),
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

export async function insertEntry(
  data: EntryInput,
  userId: string,
  db?: Queryable,
): Promise<string> {
  const entryId = uuidv4();
  const [datoValor, datoUnidad] = resolveDato(data);
  const run = async (executor: Queryable) => {
    const tags = await resolveTags(data.tags, userId, executor);
    await executor.query(
      `INSERT INTO finance_entries (
         id, fecha, tipo, accion, que, plataforma_pago, cantidad,
         detalle1, detalle2, quien, user_id,
         merchant_id, content_hash, origen, confianza,
         tags, dato_valor, dato_unidad
       ) VALUES (
         $1, $2::timestamptz, $3, $4, $5, $6, $7,
         $8, $9, $10, $11,
         $12, $13, $14, $15::numeric,
         $16::text[], $17::numeric, $18
       )`,
      [
        entryId,
        data.fecha,
        data.tipo,
        data.accion,
        data.que,
        data.plataforma_pago,
        data.cantidad,
        /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must be stored as NULL, not '' */
        data.detalle1 || null,
        /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must be stored as NULL, not '' */
        data.detalle2 || null,
        /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must fall back to 'Yo', not be stored as '' */
        data.quien || 'Yo',
        userId,
        /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must become NULL; '' is not a valid UUID */
        data.merchant_id || null,
        /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must become NULL; '' would never match the unique index */
        data.content_hash || null,
        /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an absent origen is a manual entry, not an empty one */
        data.origen || 'manual',
        data.confianza ?? null,
        tags,
        datoValor,
        datoUnidad,
      ],
    );
  };
  // Inside the caller's transaction when given one, else on its own client.
  if (db) await run(db);
  else await withClient(run);
  return entryId;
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

export async function updateEntryById(
  entryId: string,
  data: EntryInput,
  userId: string,
): Promise<void> {
  await withClient(async (client) => {
    const assignments = [
      'fecha = $1::timestamptz',
      'tipo = $2',
      'accion = $3',
      'que = $4',
      'plataforma_pago = $5',
      'cantidad = $6',
      'detalle1 = $7',
      'detalle2 = $8',
      'quien = $9',
    ];
    const params: unknown[] = [
      data.fecha,
      data.tipo,
      data.accion,
      data.que,
      data.plataforma_pago,
      data.cantidad,
      /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must be stored as NULL, not '' */
      data.detalle1 || null,
      /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must be stored as NULL, not '' */
      data.detalle2 || null,
      /* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- empty string must fall back to 'Yo', not be stored as '' */
      data.quien || 'Yo',
    ];

    // Left out of the input, the stored tags and dato stay as they are.
    if (data.tags !== undefined) {
      params.push(await resolveTags(data.tags, userId, client));
      assignments.push(`tags = $${params.length}::text[]`);
    }
    if (data.dato_valor !== undefined || data.dato_unidad !== undefined) {
      params.push(...resolveDato(data));
      assignments.push(
        `dato_valor = $${params.length - 1}::numeric`,
        `dato_unidad = $${params.length}`,
      );
    }

    params.push(entryId, userId);
    await client.query(
      `UPDATE finance_entries
          SET ${assignments.join(', ')},
              updated_at = NOW()
        WHERE id = $${params.length - 1}
          AND user_id = $${params.length}`,
      params,
    );
  });
}

export async function deleteEntryById(
  entryId: string,
  userId: string,
): Promise<void> {
  await withClient(async (client) => {
    await client.sql`
      DELETE FROM finance_entries
       WHERE id = ${entryId}
         AND user_id = ${userId}
    `;
  });
}

export async function deleteEntriesByIds(
  ids: string[],
  userId: string,
): Promise<void> {
  if (ids.length === 0) return;
  await withClient(async (client) => {
    await client.query(
      `DELETE FROM finance_entries
        WHERE user_id = $1
          AND id = ANY($2::text[])`,
      [userId, ids],
    );
  });
}

/**
 * Mark a screenshot capture waiting for review (`captura_revisar...`) as
 * reviewed (`captura`), which also clears its stored review reasons. Returns
 * what the owner confirmed, so the caller can teach the merchant memory, or
 * `null` when there was nothing to promote: not a capture of this user, one
 * already reviewed, or one saved with a zero amount (a foreign payment with
 * no euros on screen), which stays pending until the owner enters the euros.
 *
 * Only pending captures, so the merchant memory learns from each capture
 * once: a second confirmation, or any later edit, is a no-op. One statement,
 * so the check and the change cannot interleave.
 */
export async function promoteCapture(
  entryId: string,
  userId: string,
): Promise<{ que: string; tipo: string; plataforma_pago: string } | null> {
  return await withClient(async (client) => {
    const result = await client.query(
      `UPDATE finance_entries
          SET origen = 'captura',
              updated_at = NOW()
        WHERE id = $1
          AND user_id = $2
          AND origen LIKE $3
          AND cantidad > 0
        RETURNING que, tipo, plataforma_pago`,
      [entryId, userId, PENDING_ORIGEN_PATTERN],
    );
    return (
      (result.rows[0] as
        | { que: string; tipo: string; plataforma_pago: string }
        | undefined) ?? null
    );
  });
}
