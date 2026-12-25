/**
 * Reads the amounts that a person types into a form.
 *
 * A form holds a number while it shows a stored or a computed one, and a text
 * as soon as someone types. So a stored 12.345 never turns into 12345.
 */

export const INVALID_AMOUNT = 'Número no válido. Escríbelo así: 1.234,56';

/** The digits with a dot for the decimals, or nothing if it is no number. */
function plainDigits(text: string): string | undefined {
  if (/^\d*[.,]?\d*(e[+-]?\d+)?$/i.test(text)) return text.replace(',', '.');
  // 1.234.567,89
  if (/^[1-9]\d{0,2}(\.\d{3})+(,\d*)?$/.test(text)) {
    return text.replaceAll('.', '').replace(',', '.');
  }
  // 1,234,567.89
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(text)) {
    return text.replaceAll(',', '');
  }
  return undefined;
}

/** An amount in euros. NaN when the text cannot be read. */
export function readEuros(value: number | string): number {
  if (typeof value === 'number') return value;
  // A single dot before three digits marks the thousands: 1.234
  const plain = /^[1-9]\d{0,2}\.\d{3}$/.test(value)
    ? value.replace('.', '')
    : plainDigits(value);
  if (plain === undefined || /^\d{10}|\.\d{3}/.test(plain)) return NaN;
  return Number(plain);
}

/** A price or a quantity of Cripto: 1.234 has three decimals here. */
export function readNumber(value: number | string): number {
  return typeof value === 'number' ? value : Number(plainDigits(value) ?? NaN);
}

const STORED = new Intl.NumberFormat('es-ES', {
  useGrouping: false,
  maximumFractionDigits: 20,
});

type Typing = Pick<HTMLInputElement, 'value' | 'selectionEnd'>;

/** A third decimal, after a sign that can only be the decimal one. */
const THIRD_DECIMAL = /^([\d.]*,|0*\.)\d{3,}$/;

/** What stays in a field for euros after a key, a paste or a deletion. */
function typeEuros({ value, selectionEnd }: Typing, before: string): string {
  let text = value.replace(/[^\d.,]/g, '');
  // Only what was added at the end is cut. In the middle, a person may add the
  // new digit before they delete the old one.
  if (selectionEnd === value.length) {
    const kept = text.startsWith(before) ? before.length : 0;
    while (text.length > kept && THIRD_DECIMAL.test(text)) {
      text = text.slice(0, -1);
    }
  }
  const whole = text.replace(/(,\d*|\.\d{0,2})$/, '').replace(/\D/g, '');
  return whole.length > 9 && text.length > before.length ? before : text;
}

/** The same for Cripto. A spreadsheet writes a tiny quantity as 1,5E-07. */
function typeNumber({ value }: Typing): string {
  return value.replace(/(\de[+-]?\d+)|[^\d.,]/gi, '$1');
}

function textInput(
  value: number | string,
  onChange: (typed: string) => void,
  type: typeof typeEuros,
) {
  const shown = typeof value === 'number' ? STORED.format(value) : value;
  return {
    type: 'text',
    inputMode: 'decimal',
    autoComplete: 'off',
    value: shown,
    onChange: ({ target }: { target: Typing }) => {
      const text = type(target, shown);
      // What is typed after a lone 0 takes its place.
      const typed = shown === '0' ? text.replace(/^0(?=\d)/, '') : text;
      if (typed !== shown) onChange(typed);
    },
  } as const;
}

/** The props of a field for euros. A zero shows as an empty field. */
export function euroInput(
  value: number | string,
  onChange: (typed: string) => void,
) {
  return textInput(value === 0 ? '' : value, onChange, typeEuros);
}

/** The props of a field for a price or a quantity of Cripto. */
export function numberInput(
  value: number | string,
  onChange: (typed: string) => void,
) {
  return textInput(value, onChange, typeNumber);
}
