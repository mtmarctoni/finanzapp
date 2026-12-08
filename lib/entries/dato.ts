/**
 * Rules for a dato: an optional measured number with its unit, such as
 * "172 km" or "365,573 kWh". The value and the unit are stored apart
 * (`dato_valor`, `dato_unidad`) and are either both set or both empty.
 */

export const MAX_DATO_UNIDAD_LENGTH = 32;

const NUMBER_PATTERN = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;

/**
 * Reads a number typed with a comma or a dot as the decimal separator.
 * Returns null for anything that is not a plain finite number.
 */
function toNumber(valor: unknown): number | null {
  if (typeof valor === 'number') {
    return Number.isFinite(valor) ? valor : null;
  }
  if (typeof valor !== 'string') return null;
  const text = valor.trim();
  if (!NUMBER_PATTERN.test(text)) return null;
  const number = Number(text.replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

/**
 * Parses a dato from form or API input. Returns null when the value or the
 * unit is missing or blank, or the value is not a finite number.
 *
 * Throws when the unit is longer than {@link MAX_DATO_UNIDAD_LENGTH}
 * characters.
 */
export function parseDato(
  valor: unknown,
  unidad: unknown,
): { dato_valor: number; dato_unidad: string } | null {
  const dato_valor = toNumber(valor);
  if (dato_valor === null) return null;
  if (typeof unidad !== 'string') return null;
  const dato_unidad = unidad.trim();
  if (!dato_unidad) return null;
  if (dato_unidad.length > MAX_DATO_UNIDAD_LENGTH) {
    throw new Error('Unidad demasiado larga');
  }
  return { dato_valor, dato_unidad };
}

const DATO_FORMAT = new Intl.NumberFormat('es-ES', {
  maximumFractionDigits: 3,
});

/**
 * Formats a stored dato for display, e.g. "172 km" or "365,573 kWh": es-ES
 * grouping, up to 3 decimals, no trailing zeros. `valor` may be the string
 * Postgres returns for a NUMERIC column. Returns null when there is no dato.
 */
export function formatDato(
  valor: number | string | null,
  unidad: string | null,
): string | null {
  const number = toNumber(valor);
  const unit = unidad?.trim();
  if (number === null || !unit) return null;
  return `${DATO_FORMAT.format(number)} ${unit}`;
}
