import { entryDateFields, localFields } from '@/components/entry-date';
import { parseOrigen } from '@/lib/captures/origen';
import { formatDato } from '@/lib/entries/dato';
import { formatCurrency, shouldSplitTransaction } from '@/lib/utils';
import type {
  ChangeVia,
  EntryChange,
  EntryHistory,
  EntrySnapshot,
} from '@/types/entry-history';

import { MONTHS } from './record-format';

/** The lines of an entry as the window of a record says them, in Spanish. */

interface HistoryItem {
  key: string;
  title: string;
  /** "26 dic, 13:05". Empty when only the day is known. */
  when: string;
  details: string[];
}

export interface HistoryText {
  /** For the closed row: who created it, and how often it changed. */
  summary: string;
  items: HistoryItem[];
}

interface Options {
  timeZone: string;
  now: Date;
}

const EMPTY = '—';

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

const clock = (hora: number, minuto: number) =>
  `${String(hora).padStart(2, '0')}:${String(minuto).padStart(2, '0')}`;

/** "25 dic 2025" for `2025-12-25`. */
function fullDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return `${date} ${MONTHS[month - 1]} ${year}`;
}

/** The same without the year when it is the year of `now`. */
function shortDay(day: string, { timeZone, now }: Options): string {
  const thisYear = localFields(now, timeZone).fecha.slice(0, 4);
  return fullDay(day).replace(` ${thisYear}`, '');
}

function whenOf(line: EntryChange, options: Options): string {
  const at = localFields(new Date(line.created_at), options.timeZone);
  return `${shortDay(at.fecha, options)}, ${clock(at.hora, at.minuto)}`;
}

/** Who created an entry, and the title that says so. */
function creatorOf(
  via: ChangeVia,
  actorName: string | null,
): { name: string; title: string } {
  // The three ways with a key always store its name.
  const name = actorName ?? '';
  switch (via) {
    case 'app':
      return { name: 'Tú', title: 'Tú lo creaste' };
    case 'duplicate':
      return { name: 'Tú', title: 'Tú lo duplicaste de otro registro' };
    case 'recurring':
      return { name: 'Tú', title: 'Tú lo creaste desde Recurrentes' };
    case 'chat':
      return { name: 'El Asistente', title: 'El Asistente lo creó' };
    case 'capture':
      return { name, title: `Llegó como captura (${name})` };
    case 'api':
      return { name, title: `${name} lo creó` };
    case 'agent':
      return { name, title: `${name} lo guardó` };
  }
}

const isShared = (entry: EntrySnapshot) =>
  shouldSplitTransaction(entry.plataforma_pago, entry.detalle1, entry.accion);

/** The fields of an entry as the form shows them, in its order. */
function fieldsOf(entry: EntrySnapshot, options: Options): [string, string][] {
  const shared = isShared(entry);
  const { fecha, hora, minuto } = entryDateFields(
    entry.fecha,
    options.timeZone,
  );
  const fields: [string, string | null][] = [
    [
      shared ? 'Importe total' : 'Cantidad',
      formatCurrency(shared ? entry.cantidad * 2 : entry.cantidad),
    ],
    ['Acción', entry.accion],
    ['Qué', entry.que],
    ['Categoría', entry.tipo],
    ['Plataforma de pago', entry.plataforma_pago],
    ['Quién', (entry.quien ?? '').trim() || 'Yo'],
    ['Fecha', shortDay(fecha, options)],
    ['Hora', clock(hora, minuto)],
    ['Nota', entry.detalle1],
    ['Comercio', entry.detalle2],
    ['Etiquetas', entry.tags.join(', ')],
    ['Dato', formatDato(entry.dato_valor, entry.dato_unidad)],
  ];
  return fields.map(([label, text]) => [label, (text ?? '').trim() || EMPTY]);
}

const isWaiting = (entry: EntrySnapshot) =>
  parseOrigen(entry.origen).kind === 'pending';

/**
 * A change or a confirmation, by what reads differently in it and not by its
 * `action`: a save can turn an empty text into nothing, and that is no change
 * for the reader. Null when there is nothing to say.
 */
function changeOf(
  line: EntryChange,
  options: Options,
): { title: string; details: string[]; counts: boolean } | null {
  if (!line.before || !line.after) return null;
  const old = fieldsOf(line.before, options);
  const details = fieldsOf(line.after, options).flatMap(([label, text], i) =>
    text === old[i][1] ? [] : [`${label}: ${old[i][1]} → ${text}`],
  );
  const reviewed = isWaiting(line.before) && !isWaiting(line.after);
  const name = line.actor_name;
  if (details.length > 0) {
    if (reviewed) details.push('Ya no espera revisión');
    const title = name ? `${name} lo cambió` : 'Tú lo cambiaste';
    return { title, details, counts: true };
  }
  if (!reviewed) return null;
  const title = name ? `${name} lo confirmó` : 'Tú lo confirmaste';
  return { title, details, counts: false };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The request of an agent. Null when its text was cut and is no JSON. */
function parseSent(sent: string): Record<string, unknown> | null {
  try {
    const body: unknown = JSON.parse(sent);
    return isObject(body) ? body : null;
  } catch {
    return null;
  }
}

/** What an agent sent, and what FinanzApp put in. */
function sentDetails(line: EntryChange, options: Options): string[] {
  if (!line.sent || !line.after) return [];
  const body = parseSent(line.sent);
  if (!body) return ['Envió un texto demasiado largo para mostrarlo'];

  // '' for a field that was not sent, or that has another type.
  const text = (value: unknown) =>
    typeof value === 'string' ? oneLine(value) : '';
  const labelled = (label: string, value: string | null) =>
    value ? `${label}: ${value}` : '';

  const comercio = text(body.comercio);
  const categoria = text(body.categoria);
  const pago = text(body.pago);
  const dia = text(body.dia);
  const etiquetas = Array.isArray(body.etiquetas)
    ? body.etiquetas.map(text).filter(Boolean)
    : [];
  const dato =
    isObject(body.dato) && typeof body.dato.valor === 'number'
      ? formatDato(body.dato.valor, text(body.dato.unidad))
      : null;
  const sent = [
    typeof body.importe === 'number' ? formatCurrency(body.importe) : '',
    comercio,
    categoria,
    pago,
    /^\d{4}-\d{2}-\d{2}$/.test(dia) ? shortDay(dia, options) : '',
    text(body.hora),
    text(body.accion),
    labelled('Nota', text(body.nota)),
    labelled('Etiquetas', etiquetas.join(', ')),
    labelled('Dato', dato),
    labelled('Quién', text(body.quien)),
    body.dudoso === true ? 'con dudas' : '',
  ].filter(Boolean);

  const { after } = line;
  const chosen = [
    [text(after.detalle2), comercio],
    [oneLine(`${after.tipo} > ${after.que}`), categoria],
    [text(after.plataforma_pago), pago],
  ].flatMap(([stored, asked]) => (stored && stored !== asked ? [stored] : []));
  if (isShared(after) && after.cantidad > 0) {
    chosen.push(`tu mitad, ${formatCurrency(after.cantidad)}`);
  }

  const frase = text(body.frase);
  return [
    frase && `«${frase}»`,
    labelled('Envió', sent.join(' · ')),
    labelled('FinanzApp puso', chosen.join(' · ')),
  ].filter(Boolean);
}

export function historyText(
  history: EntryHistory,
  options: Options,
): HistoryText {
  const items: HistoryItem[] = [];
  let creator: string | null = null;
  let changes = 0;

  for (const line of history.lines) {
    const base = { key: line.id, when: whenOf(line, options) };
    if (line.action === 'created') {
      const { name, title } = creatorOf(line.via, line.actor_name);
      creator = name;
      const details = line.via === 'agent' ? sentDetails(line, options) : [];
      items.push({ ...base, title, details });
      continue;
    }
    // Also skips `deleted`, which has no `after`: that entry has no window.
    const change = changeOf(line, options);
    if (!change) continue;
    if (change.counts) changes += 1;
    items.push({ ...base, title: change.title, details: change.details });
  }

  const count =
    changes > 0 ? `${changes} ${changes === 1 ? 'cambio' : 'cambios'}` : '';
  if (creator !== null) {
    return { summary: [creator, count].filter(Boolean).join(' · '), items };
  }

  // Saved before the app kept lines.
  const title = history.created_at
    ? `Creado el ${fullDay(localFields(new Date(history.created_at), options.timeZone).fecha)}`
    : 'Creado antes de este historial';
  return {
    // Both together do not fit on a phone.
    summary: count || title,
    items: [{ key: 'created', title, when: '', details: [] }, ...items],
  };
}
