/**
 * How the state of a screenshot capture, or of an entry that an agent saved,
 * is written into `finance_entries.origen`, and read back. Nothing else
 * should build or compare these strings.
 *
 * - `captura`: confirmed by the owner. Captures saved before December 2026
 *   are also `captura` when the read raised no doubt.
 * - `captura_revisar`: waiting for the owner, with nothing in particular to
 *   check. Every new capture waits.
 * - `captura_revisar:<codes>`: waiting, with something to check. Each code is
 *   one letter for one reason (`captura_revisar:dm` is a possible duplicate
 *   in another currency). `origen` is `VARCHAR(32)`, which leaves room for 16
 *   codes.
 * - `agente`: saved by a personal agent with nothing to check, or confirmed
 *   by the owner.
 * - `agente_revisar:<codes>`: saved by an agent and waiting, with the same
 *   codes.
 *
 * Reasons live here rather than in `detalle1`/`detalle2` so no generated text
 * ends up in a field the owner edits, and confirming (which cuts `origen`
 * before `_revisar`, so the source stays) clears them in the same statement.
 */

export const ORIGEN_CAPTURA = 'captura';
export const ORIGEN_AGENTE = 'agente';
const PENDING_SUFFIX = '_revisar';
const PENDING = `${ORIGEN_CAPTURA}${PENDING_SUFFIX}`;
const AGENT_PENDING = `${ORIGEN_AGENTE}${PENDING_SUFFIX}`;

/**
 * Every pending entry, from a capture or an agent, for `origen LIKE $n`. The
 * underscore is escaped so it matches only itself.
 */
export const PENDING_ORIGEN_PATTERN = '%\\_revisar%';

/**
 * The `origen` of an entry that was read from an image and is not pending: a
 * confirmed capture, or a ticket photo saved through the form. Before
 * December 2026 both held the shop in Qué. `agente` is not here: it was not
 * read from an image.
 */
export const IMAGE_ORIGENES = [ORIGEN_CAPTURA, 'receipt'] as const;

/**
 * SQL condition, for a query over `finance_entries`, that leaves out every
 * entry still waiting for the owner. Only what the owner typed or
 * confirmed says how they file a shop.
 */
export const CONFIRMED_ENTRY_SQL = `COALESCE(origen, '') NOT LIKE '${PENDING_ORIGEN_PATTERN}'`;

/**
 * SQL condition, for a query over `finance_entries`, that leaves out exactly
 * one kind of row: an entry still waiting for review that was saved at 0 €
 * because its euro amount is not known. That row is a placeholder, not a 0 €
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
  | 'categoria'
  | 'falta_importe'
  | 'pago'
  | 'agente_dudoso';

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
  falta_importe: 'i',
  pago: 'p',
  agente_dudoso: 'g',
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
    falta_importe: 'Falta el importe',
    pago: 'Comprueba la forma de pago',
    agente_dudoso: 'El agente no estaba seguro',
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
  return `${PENDING}:${codesOf(reasons)}`;
}

/** `agente`, or `agente_revisar:<codes>` when there is something to check. */
export function agentOrigen(reasons: readonly ReviewReason[]): string {
  if (reasons.length === 0) return ORIGEN_AGENTE;
  return `${AGENT_PENDING}:${codesOf(reasons)}`;
}

function codesOf(reasons: readonly ReviewReason[]): string {
  return [...new Set(reasons.map((reason) => CODES[reason]))].join('');
}

/** Whether an agent saved it, waiting or not. */
export function isFromAgent(origen: string | null | undefined): boolean {
  return (
    origen === ORIGEN_AGENTE ||
    origen === AGENT_PENDING ||
    (origen?.startsWith(`${AGENT_PENDING}:`) ?? false)
  );
}

export type CaptureState =
  | { kind: 'reviewed' }
  | { kind: 'pending'; reasons: ReviewReason[] }
  | { kind: 'other' };

export function parseOrigen(origen: string | null | undefined): CaptureState {
  if (origen === ORIGEN_CAPTURA || origen === ORIGEN_AGENTE) {
    return { kind: 'reviewed' };
  }
  for (const prefix of [PENDING, AGENT_PENDING]) {
    if (origen === prefix) return { kind: 'pending', reasons: [] };
    if (origen?.startsWith(`${prefix}:`)) {
      const reasons = Array.from(origen.slice(prefix.length + 1))
        .map((code) => BY_CODE.get(code))
        .filter((reason): reason is ReviewReason => reason !== undefined);
      return { kind: 'pending', reasons };
    }
  }
  return { kind: 'other' };
}
