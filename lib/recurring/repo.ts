import { withCaptureLock } from '@/lib/captures/repo';
import { withPool, type Queryable } from '@/lib/db';
import { storedOf } from '@/lib/recurring/amount';
import { dateProblem, type Schedule } from '@/lib/recurring/rhythm';
import { longDay } from '@/lib/recurring/words';
import { foldText } from '@/lib/search-text';
import type { PaymentInput } from '@/types/recurring';

/**
 * Database access for the payments of Recurrentes: `recurring_records`, and the
 * lines of `recurring_due_dates`. A line has no user of its own, so every query
 * on it goes through the payment or the entry of the user.
 */

interface DueDateLine {
  due_date: string;
  entry_id: string | null;
  found: boolean;
}

/** A payment as the database holds it, with its lines by due date. */
export interface Payment extends Schedule {
  id: string;
  name: string;
  accion: 'Ingreso' | 'Gasto' | 'Inversión';
  tipo: string;
  detalle1: string;
  detalle2: string;
  quien: string;
  tags: string[];
  plataforma_pago: string;
  /** What an entry gets: on the shared account the owner's half. */
  amount: number;
  cuenta_pagos: boolean;
  /** Null without a known end, and always when `cuenta_pagos` is off. */
  plan_total: number | null;
  refused_entries: string[];
  lines: DueDateLine[];
}

/** All payments of a user, by name. Inside `db` when given. */
export async function listPayments(
  userId: string,
  db?: Queryable,
): Promise<Payment[]> {
  const run = async (executor: Queryable) => {
    // The days come as text: as dates the driver would give them in local time.
    const result = await executor.query(
      `SELECT r.id, r.name, r.accion, r.tipo, r.detalle1, r.detalle2, r.quien,
              r.tags, r.plataforma_pago, r.amount, r.active, r.cuenta_pagos,
              CASE WHEN r.cuenta_pagos THEN r.plan_total END AS plan_total,
              r.every_n, r.unit, r.first_dates::text[] AS first_dates,
              r.starts_on::text AS starts_on, r.ends_on::text AS ends_on,
              r.refused_entries,
              COALESCE(
                json_agg(
                  json_build_object(
                    'due_date', d.due_date::text,
                    'entry_id', d.entry_id,
                    'found', d.found
                  ) ORDER BY d.due_date
                ) FILTER (WHERE d.record_id IS NOT NULL),
                '[]'
              ) AS lines
         FROM recurring_records r
         LEFT JOIN recurring_due_dates d ON d.record_id = r.id
        WHERE r.user_id = $1
        GROUP BY r.id
        ORDER BY r.name, r.created_at, r.id`,
      [userId],
    );
    return (
      result.rows as (Omit<Payment, 'amount' | 'plan_total'> & {
        amount: string;
        plan_total: string | null;
      })[]
    ).map((row) => ({
      ...row,
      amount: Number(row.amount),
      plan_total: row.plan_total === null ? null : Number(row.plan_total),
    }));
  };
  return db ? await run(db) : await withPool(run);
}

/** A sentence for the form, and the status of the answer. */
export interface Refusal {
  error: string;
  status: 404 | 409 | 422;
}

/** Why the dates of `input` cannot be saved, or null. */
function refuseDates(
  input: PaymentInput,
  kept: readonly string[],
  savedUntil: string | null,
): Refusal | null {
  const problem = dateProblem(input, kept, savedUntil);
  if (problem === null) return null;
  const savedDay = savedUntil === null ? '' : longDay(savedUntil);
  const sentences = {
    missing: 'Di cuándo es el próximo pago.',
    'out-of-range': 'Elige un día entre el 1 ene 2027 y el 31 dic 2099.',
    saved: `Ya está guardado hasta el ${savedDay}. Elige un día posterior.`,
    'same-day': 'Elige dos días distintos del mes.',
    'ends-before': 'Termina antes del próximo pago.',
  };
  return { error: sentences[problem], status: 422 };
}

/**
 * Entries without a link are counted by name and kind. So a payment that counts
 * shares its name with no other one of its kind, also not with a paused one.
 */
function refuseName(
  input: PaymentInput,
  others: readonly Payment[],
): Refusal | null {
  const name = foldText(input.name.trim());
  const twin = others.find(
    (other) =>
      other.accion === input.accion &&
      foldText(other.name.trim()) === name &&
      (other.cuenta_pagos || input.cuenta_pagos),
  );
  if (!twin) return null;
  return {
    error: `Ya hay un pago que se llama «${twin.name}», y uno de los dos cuenta sus pagos. Dale otro nombre.`,
    status: 409,
  };
}

/** The day of an entry of this user that has no link yet. */
async function readFreeEntry(
  entryId: string,
  userId: string,
  db: Queryable,
): Promise<{ dia: string } | Refusal> {
  const result = await db.query(
    `SELECT (e.fecha AT TIME ZONE 'UTC')::date::text AS dia,
            d.entry_id IS NOT NULL AS linked
       FROM finance_entries e
       LEFT JOIN recurring_due_dates d ON d.entry_id = e.id
      WHERE e.id = $1 AND e.user_id = $2`,
    [entryId, userId],
  );
  const entry = result.rows[0] as { dia: string; linked: boolean } | undefined;
  if (!entry) return { error: 'Esta entrada ya no existe.', status: 404 };
  if (entry.linked) {
    return { error: 'Esta entrada ya es de un pago recurrente.', status: 409 };
  }
  return { dia: entry.dia };
}

/** The columns that the form fills, in the order of {@link inputValues}. */
const INPUT_COLUMNS = `name, accion, tipo, detalle1, detalle2, quien, amount,
  active, plataforma_pago, tags, cuenta_pagos, plan_total, every_n, unit,
  first_dates, ends_on`;

function inputValues(input: PaymentInput): unknown[] {
  return [
    input.name,
    input.accion,
    input.tipo,
    input.detalle1,
    input.detalle2,
    input.quien,
    storedOf(input.importe, input),
    input.active,
    input.plataforma_pago,
    input.tags,
    input.cuenta_pagos,
    input.plan_total,
    input.every_n,
    input.unit,
    input.first_dates,
    input.ends_on,
  ];
}

/**
 * Stores a new payment. With `entry_id`, from "Se repite", also the link to that
 * entry: its day is the first due date that is done.
 */
export async function createPayment(
  input: PaymentInput & { entry_id?: string },
  userId: string,
): Promise<{ id: string } | Refusal> {
  return await withCaptureLock(userId, async (db) => {
    const { entry_id } = input;
    let entryDay: string | null = null;
    if (entry_id !== undefined) {
      const entry = await readFreeEntry(entry_id, userId, db);
      if ('error' in entry) return entry;
      entryDay = entry.dia;
    }

    const refusal =
      refuseDates(input, entryDay === null ? [] : [entryDay], entryDay) ??
      refuseName(input, await listPayments(userId, db));
    if (refusal) return refusal;

    const result = await db.query(
      `INSERT INTO recurring_records (${INPUT_COLUMNS}, user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
               $15, $16, $17)
       RETURNING id`,
      [...inputValues(input), userId],
    );
    const { id } = result.rows[0] as { id: string };
    if (entryDay !== null) {
      await db.query(
        `INSERT INTO recurring_due_dates (record_id, due_date, entry_id, found)
         VALUES ($1, $2, $3, true)`,
        [id, entryDay, entry_id],
      );
    }
    return { id };
  });
}

/**
 * From which day the due dates count. A pause that ends today asks for nothing
 * before today. A new date needs no such day: it counts from itself. But when
 * the other one of two dates stays, that one must still skip the pause, and the
 * new date must not be cut off.
 */
function startsOn(
  current: Payment,
  input: PaymentInput,
  kept: readonly string[],
  today: string,
): string | null {
  const start = !current.active && input.active ? today : current.starts_on;
  const fresh = input.first_dates.filter((day) => !kept.includes(day));
  if (fresh.length === 0) return start;
  if (fresh.length === input.first_dates.length || start === null) return null;
  return start < fresh[0] ? start : fresh[0];
}

/** Stores what the form says of a payment. What is saved of it stays. */
export async function updatePayment(
  id: string,
  input: PaymentInput,
  userId: string,
  today: string,
): Promise<{ id: string } | Refusal> {
  return await withCaptureLock(userId, async (db) => {
    const payments = await listPayments(userId, db);
    const current = payments.find((payment) => payment.id === id);
    if (!current) return { error: 'Este pago ya no existe.', status: 404 };

    const kept =
      input.every_n === current.every_n && input.unit === current.unit
        ? current.first_dates
        : [];
    // An old payment without a date may wait for it.
    const undated =
      current.first_dates.length === 0 && input.first_dates.length === 0;
    const renamed =
      input.name.trim() !== current.name.trim() ||
      input.accion !== current.accion ||
      input.cuenta_pagos !== current.cuenta_pagos;
    const savedUntil = current.lines.at(-1)?.due_date ?? null;
    const refusal =
      (undated ? null : refuseDates(input, kept, savedUntil)) ??
      (renamed
        ? refuseName(
            input,
            payments.filter((payment) => payment !== current),
          )
        : null);
    if (refusal) return refusal;

    await db.query(
      `UPDATE recurring_records
          SET (${INPUT_COLUMNS}, starts_on) =
              ($1, $2, $3, $4, $5, $6, $7::numeric, $8::boolean, $9, $10::text[],
               $11::boolean, $12::numeric, $13::smallint, $14, $15::date[],
               $16::date, $17::date)
        WHERE id = $18 AND user_id = $19`,
      [
        ...inputValues(input),
        startsOn(current, input, kept, today),
        id,
        userId,
      ],
    );
    return { id };
  });
}

/** Deletes a payment and its lines. Its entries stay. False when there is none. */
export async function deletePayment(
  id: string,
  userId: string,
): Promise<boolean> {
  return await withCaptureLock(userId, async (db) => {
    const result = await db.query(
      'DELETE FROM recurring_records WHERE id = $1 AND user_id = $2',
      [id, userId],
    );
    return (result.rowCount ?? 0) > 0;
  });
}
