import { listActiveCategories, listPeople } from '@/lib/agent/repo';
import { refuse, type Checked } from '@/lib/agent/request';
import type { Guide } from '@/lib/agent/schema';
import {
  countPendingCaptures,
  listPaymentPlatforms,
} from '@/lib/captures/repo';
import { STANDARD_CATEGORIES } from '@/lib/categories';
import { listUserTags } from '@/lib/entries/repo';
import {
  buildPairList,
  foldName,
  matchPair,
  pairLine,
  type Pair,
  type UsedPair,
} from '@/lib/filing/pairs';
import { listUsedComercios, listUsedPairs } from '@/lib/filing/repo';
import { groupShops } from '@/lib/filing/shops';
import { madridClock, madridToday } from '@/lib/receipts/madrid-date';
import { OWNER_TIME_ZONE } from '@/lib/utils';

/**
 * The names the owner uses: what the guide offers to an agent, and what a
 * category, a payment method and a person are checked against.
 */

/** Each list has the most used first, and two spellings of one name once. */
export interface OwnerLists {
  /** Every "Categoría > Qué" of the last 24 months. */
  pairs: Pair[];
  /** The Categorías used in those months, then the other active ones. */
  categories: string[];
  /** Never empty. */
  payments: string[];
  /** Always with "Yo". */
  people: string[];
}

/** The owner, as `quien` has them. */
const OWNER = 'Yo';
const FIRST_PAYMENTS = ['Tarjeta', 'Efectivo'];

/** How long the lists of the guide are at most. */
const MAX_LINES = 300;
const MAX_SHOPS = 200;
const MAX_GUIDE_TAGS = 100;

/** Every text column of an entry holds this much. */
const MAX_QUE = 255;

/** Names in a sentence. `allowed` always holds all of them. */
const MAX_NAMED = 8;

/** Without blanks; the first spelling of a name wins. */
function uniqueNames(names: readonly string[]): string[] {
  const byKey = new Map<string, string>();
  for (const name of names) {
    const key = foldName(name);
    if (key && !byKey.has(key)) byKey.set(key, name);
  }
  return [...byKey.values()];
}

/** The Categorías of these lines, each with all its uses added up. */
function usedCategories(used: readonly UsedPair[]): string[] {
  const uses = new Map<string, number>();
  for (const { tipo, veces } of used) {
    uses.set(foldName(tipo), (uses.get(foldName(tipo)) ?? 0) + veces);
  }
  const usesOf = (tipo: string) => uses.get(foldName(tipo)) ?? 0;
  return uniqueNames(
    used
      .toSorted((a, b) => b.veces - a.veces || a.orden - b.orden)
      .map(({ tipo }) => tipo),
  ).toSorted((a, b) => usesOf(b) - usesOf(a));
}

export async function loadOwnerLists(
  userId: string,
  now: Date,
): Promise<OwnerLists> {
  const [used, active, platforms, quienes] = await Promise.all([
    listUsedPairs(userId, now),
    listActiveCategories(userId),
    listPaymentPlatforms(userId),
    listPeople(userId),
  ]);
  const categories = uniqueNames([...usedCategories(used), ...active]);
  const payments = uniqueNames(platforms);
  return {
    pairs: buildPairList(used, { pairs: Infinity, chars: Infinity }),
    categories: categories.length > 0 ? categories : [...STANDARD_CATEGORIES],
    payments: payments.length > 0 ? payments : FIRST_PAYMENTS,
    people: uniqueNames([...quienes, OWNER]),
  };
}

/** "Comida, Coche, Salud"; a long list ends in "… y 4 más". */
function named(names: readonly string[]): string {
  const shown = names.slice(0, MAX_NAMED).join(', ');
  const rest = names.length - MAX_NAMED;
  return rest > 0 ? `${shown} y ${rest} más` : shown;
}

/** Each way to split the text at one ">", from the left. */
function splits(text: string): Pair[] {
  const parts = text.split('>');
  return parts.slice(1).map((_, i) => ({
    tipo: parts
      .slice(0, i + 1)
      .join('>')
      .trim(),
    que: parts
      .slice(i + 1)
      .join('>')
      .trim(),
  }));
}

/**
 * The line that was sent, in the owner's spelling. A name may hold the sign
 * ">", so the text is first compared whole, and then split at each sign.
 *
 * `used`: the owner has this line. A new Qué under one of their Categorías is
 * allowed.
 */
export function pickCategory(
  text: string,
  lists: OwnerLists,
): Checked<{ pair: Pair; used: boolean }> {
  const { pairs, categories } = lists;
  const line = matchPair(text, pairs);
  if (line) return { ok: true, value: { pair: line, used: true } };

  const findCategory = (name: string) =>
    categories.find((category) => foldName(category) === foldName(name));

  for (const { tipo, que } of splits(text)) {
    const category = findCategory(tipo);
    if (category === undefined || !que) continue;
    const known = pairs.find(
      (pair) =>
        foldName(pair.tipo) === foldName(tipo) &&
        foldName(pair.que) === foldName(que),
    );
    if (known) return { ok: true, value: { pair: known, used: true } };
    if (que.length > MAX_QUE) {
      return refuse(
        `El Qué de «categoria» debe ser un texto de ${MAX_QUE} letras como mucho.`,
        { field: 'categoria' },
      );
    }
    return { ok: true, value: { pair: { tipo: category, que }, used: false } };
  }

  // Only one side was sent: "Coche", "Coche >" or "Gasolina".
  const side = foldName(text.replace(/^\s*>|>\s*$/g, ''));
  const lines = pairs
    .filter((pair) => [pair.tipo, pair.que].map(foldName).includes(side))
    .map(pairLine);
  if (lines.length > 0) {
    return refuse(`«${text}» no es «Categoría > Qué».`, {
      field: 'categoria',
      hint: `Usa una de estas: ${named(lines)}.`,
      allowed: lines,
    });
  }

  const unknown = text.split('>')[0].trim() || text;
  return refuse(
    findCategory(side) === undefined
      ? `No conozco la categoría «${unknown}».`
      : `«${text}» no es «Categoría > Qué».`,
    {
      field: 'categoria',
      hint: `Usa una de estas, seguida de «> Qué»: ${named(categories)}.`,
      allowed: categories,
    },
  );
}

const findName = (text: string, names: readonly string[]) =>
  names.find((name) => foldName(name) === foldName(text));

export function pickPayment(text: string, lists: OwnerLists): Checked<string> {
  const { payments } = lists;
  const value = findName(text, payments);
  if (value !== undefined) return { ok: true, value };
  return refuse(`No conozco la forma de pago «${text}».`, {
    field: 'pago',
    hint: `Usa una de estas: ${named(payments)}.`,
    allowed: payments,
  });
}

export function pickPerson(text: string, lists: OwnerLists): Checked<string> {
  const { people } = lists;
  const value = findName(text, people);
  if (value !== undefined) return { ok: true, value };
  return refuse(`No conozco a «${text}».`, {
    field: 'quien',
    hint: `Usa uno de estos nombres: ${named(people)}.`,
    allowed: people,
  });
}

const WEEKDAY = new Intl.DateTimeFormat('es-ES', {
  timeZone: OWNER_TIME_ZONE,
  weekday: 'long',
});

const twoDigits = (value: number) => String(value).padStart(2, '0');

/** What an agent reads first. Names only: it leaves FinanzApp. */
export async function loadGuide(userId: string, now: Date): Promise<Guide> {
  const [lists, comercios, tags, por_revisar] = await Promise.all([
    loadOwnerLists(userId, now),
    listUsedComercios(userId),
    listUserTags(userId),
    countPendingCaptures(userId),
  ]);
  const clock = madridClock(now);
  const hoy = {
    dia: madridToday(now),
    dia_semana: WEEKDAY.format(now),
    hora: `${twoDigits(clock.hora)}:${twoDigits(clock.minuto)}`,
  };
  const shops = [...groupShops(comercios).values()].toSorted(
    (a, b) => b.veces - a.veces,
  );
  return {
    status: 'ok',
    message: `Hoy es ${hoy.dia_semana}, ${hoy.dia}, y son las ${hoy.hora} en Madrid.`,
    hoy,
    categorias: lists.pairs.slice(0, MAX_LINES).map(pairLine),
    categorias_base: lists.categories,
    pagos: lists.payments,
    comercios: shops.slice(0, MAX_SHOPS).map((shop) => shop.comercio),
    etiquetas: uniqueNames(tags).slice(0, MAX_GUIDE_TAGS),
    personas: lists.people,
    por_revisar,
  };
}
