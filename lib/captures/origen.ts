/**
 * How a screenshot capture's state is written into `finance_entries.origen`,
 * and read back. Nothing else should build or compare these strings.
 *
 * - `captura`: confirmed by the owner. Captures saved before December 2026
 *   are also `captura` when the read raised no doubt.
 * - `captura_revisar`: waiting for the owner, with nothing in particular to
 *   check. Every new capture waits.
 * - `captura_revisar:<codes>`: waiting, with something to check. Each code is
 *   one letter for one reason (`captura_revisar:dm` is a possible duplicate
 *   in another currency). `origen` is `VARCHAR(32)`, which leaves room for 16
 *   codes.
 *
 * Reasons live here rather than in `detalle1`/`detalle2` so no generated text
 * ends up in a field the owner edits, and confirming (which sets `captura`)
 * clears them in the same statement.
 */

export const ORIGEN_CAPTURA = 'captura';
const PENDING = 'captura_revisar';

/**
 * Every pending capture, for `origen LIKE $n`. The underscore is escaped so it
 * matches only itself.
 */
export const PENDING_ORIGEN_PATTERN = 'captura\\_revisar%';

/**
 * The `origen` of an entry that was read from an image and is not pending: a
 * confirmed capture, or a ticket photo saved through the form. Before
 * December 2026 both held the shop in Qué.
 */
export const IMAGE_ORIGENES = [ORIGEN_CAPTURA, 'receipt'] as const;

/**
 * SQL condition, for a query over `finance_entries`, that leaves out every
 * capture still waiting for the owner. Only what the owner typed or
 * confirmed says how they file a shop.
 */
export const CONFIRMED_ENTRY_SQL = `COALESCE(origen, '') NOT LIKE '${PENDING_ORIGEN_PATTERN}'`;

/**
 * SQL condition, for a query over `finance_entries`, that leaves out exactly
 * one kind of row: a capture still waiting for review that was saved at 0 €
 * because no euro amount was read. That row is a placeholder, not a 0 €
 * purchase, so it must not count in any count, average, minimum or list of
 * transactions. Every other row passes, including manual or API rows at 0
 * and rows with no `origen`, so results for data saved before captures
 * existed are unchanged. Sums are unaffected either way.
 *
 * Queries written as `sql` tagged templates cannot splice SQL in; they
 * spell the same condition with the pattern bound as a parameter
 * (`lib/ai/tools.ts`).
 */
export const COUNTED_ENTRY_SQL = `(cantidad <> 0 OR COALESCE(origen, '') NOT LIKE '${PENDING_ORIGEN_PATTERN}')`;

export type ReviewReason =
  | 'confianza'
  | 'duplicado'
  | 'moneda'
  | 'sin_moneda'
  | 'fecha'
  | 'lista'
  | 'documento'
  | 'direccion'
  | 'importe_alto'
  | 'compartido'
  | 'comercio_nuevo'
  | 'categoria';

/** One letter each; never reuse a letter for a different reason. */
const CODES: Record<ReviewReason, string> = {
  confianza: 'c',
  duplicado: 'd',
  moneda: 'm',
  sin_moneda: 'u',
  fecha: 'f',
  lista: 'l',
  documento: 'k',
  direccion: 'r',
  importe_alto: 'a',
  compartido: 's',
  comercio_nuevo: 'n',
  categoria: 't',
};

const BY_CODE = new Map(
  Object.entries(CODES).map(([reason, code]) => [code, reason as ReviewReason]),
);

/**
 * What the two reasons whose wording depends on the entry need to know:
 * whether it was stored without a euro amount (0 €), and whether only the
 * owner's half of a shared payment was stored.
 */
export interface ReasonContext {
  sinEuros: boolean;
  mitad: boolean;
}

const LABELS: Record<ReviewReason, string | ((ctx: ReasonContext) => string)> =
  {
    confianza: 'Lectura poco segura',
    duplicado: 'Posible duplicado',
    moneda: ({ sinEuros }) =>
      sinEuros ? 'Falta el importe en euros' : 'Comprueba el importe en euros',
    sin_moneda: 'Moneda no indicada',
    fecha: 'Fecha dudosa',
    lista: 'Elegido de una lista',
    documento: 'Tipo de captura dudoso',
    direccion: 'Gasto o ingreso dudoso',
    importe_alto: 'Importe alto',
    compartido: ({ mitad }) =>
      mitad
        ? 'Cuenta compartida: guardada la mitad'
        : '¿Cuenta compartida? Guardado entero',
    comercio_nuevo: 'Comercio nuevo',
    categoria: 'Comprueba la categoría',
  };

/** Every reason, in code order. */
export const REVIEW_REASONS = Object.keys(CODES) as ReviewReason[];

/** Shown on each pending row in Registros > Capturas. */
export function reviewLabel(reason: ReviewReason, ctx: ReasonContext): string {
  const label = LABELS[reason];
  return typeof label === 'string' ? label : label(ctx);
}

/**
 * The `origen` to store for a new capture with these review reasons. It
 * always waits for the owner, also with no reason at all.
 */
export function captureOrigen(reasons: readonly ReviewReason[]): string {
  if (reasons.length === 0) return PENDING;
  const codes = [...new Set(reasons.map((reason) => CODES[reason]))].join('');
  return `${PENDING}:${codes}`;
}

export type CaptureState =
  | { kind: 'reviewed' }
  | { kind: 'pending'; reasons: ReviewReason[] }
  | { kind: 'other' };

export function parseOrigen(origen: string | null | undefined): CaptureState {
  if (origen === ORIGEN_CAPTURA) return { kind: 'reviewed' };
  if (origen === PENDING) return { kind: 'pending', reasons: [] };
  if (origen?.startsWith(`${PENDING}:`)) {
    const reasons = Array.from(origen.slice(PENDING.length + 1))
      .map((code) => BY_CODE.get(code))
      .filter((reason): reason is ReviewReason => reason !== undefined);
    return { kind: 'pending', reasons };
  }
  return { kind: 'other' };
}
