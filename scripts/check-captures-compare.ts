import { z } from 'zod';

import {
  buildPairList,
  foldName,
  pairLine,
  type Pair,
} from '@/lib/filing/pairs';
import { normalizeMerchantName } from '@/lib/merchants/normalize';
import type { NormalizedFacts } from '@/lib/receipts/extract';

/**
 * The part of `captures:check` that needs no picture and no model: what the
 * expected file may hold, and how one read is compared with it.
 */

/**
 * One picture. An empty text means "not on the screen"; a field left out is
 * not checked. Unknown keys are ignored.
 */
const rowSchema = z.object({
  file: z.string().min(1),
  impreso: z.string().optional(),
  comercio: z.string().optional(),
  cantidad: z.number().optional(),
  fecha: z.string().optional(),
  hora: z.string().optional(),
  categoria: z.string().optional(),
  que: z.string().optional(),
});
export type ExpectedRow = z.infer<typeof rowSchema>;

export const expectedSchema = z.object({ rows: z.array(rowSchema).min(1) });

export const pairsSchema = z.array(
  z.object({ categoria: z.string(), que: z.string() }),
);

/** The list the reader picks from, with the limits the app applies. */
export function toPairs(
  rows: readonly { categoria?: string; que?: string }[],
): Pair[] {
  return buildPairList(
    rows.map((row, index) => ({
      tipo: row.categoria ?? '',
      que: row.que ?? '',
      deImagen: false,
      comercio: null,
      veces: 1,
      orden: index + 1,
    })),
  );
}

type ReadFacts = Pick<
  NormalizedFacts,
  | 'comercio'
  | 'comercioCorto'
  | 'cantidad'
  | 'cantidadEur'
  | 'fecha'
  | 'hora'
  | 'clase'
>;

/** The fields that count, in the order they are printed. */
const FIELDS = ['impreso', 'comercio', 'cantidad', 'fecha', 'hora'] as const;
type Field = (typeof FIELDS)[number];

export interface FieldResult {
  field: Field;
  ok: boolean;
  expected: string;
  read: string;
}

const NOTHING = '(nada)';
const show = (value: string | number | null) =>
  value === null || value === '' ? NOTHING : String(value);

/** Without case and extra spaces; accents count, the print has them or not. */
const samePrint = (a: string, b: string) => {
  const plain = (text: string) =>
    text.replace(/\s+/g, ' ').trim().toLowerCase();
  return plain(a) === plain(b);
};

/** The same shop. A name of only digits has no normalised form. */
const sameShop = (a: string, b: string) => {
  const key = (text: string) => normalizeMerchantName(text) || foldName(text);
  return key(a) === key(b);
};

/** Compares every counted field the expected file gives for this picture. */
export function compareRead(row: ExpectedRow, facts: ReadFacts): FieldResult[] {
  // The amount the app stores: the euro charge when the screen shows one.
  const cantidad = facts.cantidadEur ?? facts.cantidad;
  const checks: Record<
    Field,
    {
      expected: string | number | undefined;
      read: string | number | null;
      ok: boolean;
    }
  > = {
    impreso: {
      expected: row.impreso,
      read: facts.comercio,
      ok: samePrint(row.impreso ?? '', facts.comercio),
    },
    comercio: {
      expected: row.comercio,
      read: facts.comercioCorto,
      ok: sameShop(row.comercio ?? '', facts.comercioCorto),
    },
    cantidad: {
      expected: row.cantidad,
      read: cantidad,
      ok: Math.abs((row.cantidad ?? 0) - cantidad) < 0.005,
    },
    fecha: {
      expected: row.fecha,
      read: facts.fecha,
      ok: (row.fecha ?? '') === (facts.fecha ?? ''),
    },
    hora: {
      expected: row.hora,
      read: facts.hora,
      ok: (row.hora ?? '') === (facts.hora ?? ''),
    },
  };

  return FIELDS.flatMap((field) => {
    const { expected, read, ok } = checks[field];
    return expected === undefined
      ? []
      : [{ field, ok, expected: show(expected), read: show(read) }];
  });
}

/** The pair is only shown: for a known shop the ledger decides, not the model. */
export function describePair(row: ExpectedRow, facts: ReadFacts): string {
  const expected = pairLine({ tipo: row.categoria ?? '', que: row.que ?? '' });
  const read = show(facts.clase);
  if (expected === '>') return `leído ${read}`;
  return foldName(expected) === foldName(facts.clase)
    ? `${read} (igual)`
    : `esperado ${expected}, leído ${read}`;
}

/** One line per field: how many of the pictures that give it were right. */
export function totals(results: readonly FieldResult[]): string[] {
  return FIELDS.flatMap((field) => {
    const checked = results.filter((result) => result.field === field);
    if (checked.length === 0) return [];
    const right = checked.filter((result) => result.ok).length;
    return [`${field}: ${right} de ${checked.length}`];
  });
}
