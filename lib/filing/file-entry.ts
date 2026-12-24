import type { ReviewReason } from '@/lib/captures/origen';
import { normalizeCategory, STANDARD_CATEGORIES } from '@/lib/categories';
import { usableComercio } from '@/lib/filing/comercio';
import { mostUsed } from '@/lib/filing/most-used';
import {
  buildPairList,
  foldName,
  matchPair,
  type Pair,
} from '@/lib/filing/pairs';
import {
  listComerciosByPrintedName,
  listLastEntriesAt,
  listUsedComercios,
  listUsedPairs,
  otherExpensesCategory,
  type FiledEntry,
  type UsedComercio,
} from '@/lib/filing/repo';
import { normalizeMerchantName } from '@/lib/merchants/normalize';
import type { NormalizedFacts } from '@/lib/receipts/extract';

/**
 * File a payment the way the owner files that shop: Comercio, Categoría and
 * Qué, for a screenshot and for a ticket photo alike.
 *
 * The owner's own entries are the only memory. Nothing is learned or stored
 * apart, so correcting an entry is how the owner corrects the app.
 */

/** The pairs the reader picks from; empty for an owner with no entries. */
export async function loadOwnerPairs(
  userId: string,
  now: Date,
): Promise<Pair[]> {
  return buildPairList(await listUsedPairs(userId, now));
}

export interface FilingInput {
  userId: string;
  facts: Pick<NormalizedFacts, 'comercio' | 'comercioCorto' | 'clase'>;
  accion: 'Gasto' | 'Ingreso';
  /** The list the reader was given. */
  pairs: readonly Pair[];
}

export interface Filing {
  comercio: string;
  tipo: string;
  que: string;
  /** The Plataforma used most at this shop lately; `''` when not known. */
  plataformaHabitual: string;
  review: Extract<ReviewReason, 'comercio_nuevo' | 'categoria'>[];
}

/** The widest text column on `finance_entries`. */
const MAX_TEXT = 255;

/** A shop in the ledger, with every way the owner has written it. */
interface Shop {
  /** The spelling used most, then latest. */
  comercio: string;
  /** Every spelling, to look its entries up. */
  spellings: string[];
  veces: number;
}

/**
 * The shops in the ledger by normalised name. A name of only digits and
 * signs has none: that means "unknown", never "the same shop".
 */
function groupShops(used: readonly UsedComercio[]): Map<string, Shop> {
  const shops = new Map<string, Shop>();
  for (const { comercio: spelling, veces } of used.toSorted(
    (a, b) => b.veces - a.veces || a.orden - b.orden,
  )) {
    const comercio = usableComercio(spelling);
    const key = normalizeMerchantName(comercio);
    if (!key) continue;
    const shop = shops.get(key);
    if (shop) {
      shop.spellings.push(spelling);
      shop.veces += veces;
    } else {
      shops.set(key, { comercio, spellings: [spelling], veces });
    }
  }
  return shops;
}

/** Shops whose every word is in the printed name; longest name first. */
function shopsInside(printed: string, shops: Map<string, Shop>): Shop[] {
  const words = new Set(printed.split(' '));
  return [...shops]
    .filter(([key]) => key.split(' ').every((word) => words.has(word)))
    .toSorted(
      ([a, shopA], [b, shopB]) =>
        b.length - a.length || shopB.veces - shopA.veces,
    )
    .map(([, shop]) => shop);
}

/** How the owner files the shop: the pair used most, the latest on a tie. */
const usualPair = (entries: readonly FiledEntry[]) =>
  mostUsed(entries, (entry) =>
    JSON.stringify([foldName(entry.tipo), foldName(entry.que)]),
  );

/**
 * The model's pick. From the owner's list it is one of their pairs; from the
 * standard categories, shown to an owner with no entries, it is a category
 * and no Qué. `null` when the answer is on neither.
 */
function readPick(
  clase: string,
  pairs: readonly Pair[],
): { tipo: string; que: string | null } | null {
  if (pairs.length > 0) return matchPair(clase, pairs);
  if (!clase.trim()) return null;
  // `normalizeCategory` hands an unknown category back unchanged, so only an
  // answer that ends up on the list counts as recognised.
  const normalized = normalizeCategory(clase).toLowerCase();
  const tipo = STANDARD_CATEGORIES.find(
    (category) => category.toLowerCase() === normalized,
  );
  return tipo ? { tipo, que: null } : null;
}

/**
 * The shop, and the ledger spellings to look its history up with (none for a
 * new shop). The first rule that applies wins:
 *
 * 1. an entry the owner confirmed came from the same printed name;
 * 2. the printed or the short name is a shop in the ledger;
 * 3. a shop's whole name is inside the printed one, and the model picked the
 *    category the owner uses there. "Carrefour" is in "CARREFOUR EXPRESS";
 *    "Amazon" is not "Amazon Prime", which is a subscription;
 * 4. it is a new shop.
 */
async function findShop(
  { userId, facts, accion }: FilingInput,
  pickedTipo: string | null,
): Promise<{ comercio: string; spellings: string[] }> {
  const printed = normalizeMerchantName(facts.comercio);
  const short = normalizeMerchantName(facts.comercioCorto);
  const [used, linked] = await Promise.all([
    listUsedComercios(userId),
    printed ? listComerciosByPrintedName(printed, userId) : [],
  ]);
  const shops = groupShops(used);

  const confirmed = linked.map(usableComercio).find(Boolean);
  if (confirmed) {
    const shop = shops.get(normalizeMerchantName(confirmed));
    return {
      comercio: confirmed,
      // "24/7" has no normalised name; its own spelling still finds it.
      spellings: shop?.spellings ?? [confirmed],
    };
  }

  const same = shops.get(printed) ?? shops.get(short);
  if (same) return same;

  if (pickedTipo !== null) {
    for (const shop of shopsInside(printed, shops)) {
      const usual = usualPair(
        await listLastEntriesAt(shop.spellings, userId, accion),
      );
      if (usual && foldName(usual.item.tipo) === foldName(pickedTipo)) {
        return shop;
      }
    }
  }

  return { comercio: facts.comercioCorto || facts.comercio, spellings: [] };
}

export async function fileEntry(input: FilingInput): Promise<Filing> {
  const { userId, facts, accion, pairs } = input;
  const pick = readPick(facts.clase, pairs);
  const shop = await findShop(input, pick?.tipo ?? null);
  const known = shop.spellings.length > 0;
  const comercio = shop.comercio.slice(0, MAX_TEXT);

  const [sameKind, anyKind] = known
    ? await Promise.all([
        listLastEntriesAt(shop.spellings, userId, accion),
        listLastEntriesAt(shop.spellings, userId),
      ])
    : [[], []];

  const review: Filing['review'] = known ? [] : ['comercio_nuevo'];
  const usual = usualPair(sameKind);
  let pair: Pair;
  if (usual) {
    pair = usual.item;
    // Fewer than half of its entries agree.
    if (usual.count * 2 < sameKind.length) review.push('categoria');
  } else if (pick) {
    pair = { tipo: pick.tipo, que: pick.que ?? comercio };
    // A shop the owner knows, but never with this kind of movement: a first
    // refund is filed by the model's guess, so the owner checks it.
    if (known) review.push('categoria');
  } else {
    pair = { tipo: await otherExpensesCategory(userId), que: comercio };
    review.push('categoria');
  }

  return {
    comercio,
    tipo: pair.tipo,
    que: pair.que,
    plataformaHabitual:
      mostUsed(anyKind, (entry) => foldName(entry.plataforma_pago))?.item
        .plataforma_pago ?? '',
    review,
  };
}
