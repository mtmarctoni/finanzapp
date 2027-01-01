import { withPool, type Queryable } from '@/lib/db';
import type { Schedule } from '@/lib/recurring/rhythm';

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
