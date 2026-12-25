import { usableComercio } from '@/lib/filing/comercio';
import { foldName, type Pair } from '@/lib/filing/pairs';
import {
  listComerciosByPrintedName,
  listLastEntriesAt,
  listPairsAt,
  listUsedComercios,
  otherExpensesCategory,
} from '@/lib/filing/repo';
import {
  groupShops,
  shopKey,
  usualPair,
  usualPayment,
} from '@/lib/filing/shops';
import { normalizeMerchantName } from '@/lib/merchants/normalize';
import { shouldSplitTransaction } from '@/lib/utils';

/**
 * File a purchase that was said, not photographed: what was sent is kept, and
 * the owner's own entries fill in the rest.
 *
 * Nothing is learned from a spoken name. Speech can be misheard, and a name
 * linked to the wrong shop would also misfile the next bank screenshot.
 */

export interface SpokenInput {
  userId: string;
  /** The shop as it was said; `''` when none was named. */
  comercio: string;
  accion: 'Gasto' | 'Ingreso';
  /**
   * What was sent, in the owner's spelling; `null` to let the app decide.
   * `used`: on the owner's list.
   */
  categoria: { pair: Pair; used: boolean } | null;
  /** What was sent, in the owner's spelling; `''` to let the app decide. */
  pago: string;
  /** The owner's most used payment method, for a shop without one. */
  pagoHabitual: string;
}

/** What the owner has to check. Each of them is a `ReviewReason` too. */
type SpokenDoubt = 'comercio_nuevo' | 'categoria' | 'pago' | 'compartido';

export interface SpokenFiling extends Pair {
  comercio: string;
  plataforma_pago: string;
  /** In the order of `SpokenDoubt`. */
  review: SpokenDoubt[];
}

/** The widest text column on `finance_entries`. */
const MAX_TEXT = 255;

/** Qué of a purchase with no shop and no category. */
const NO_QUE = 'Otros';

/**
 * The shop, and the ledger spellings to look its history up with (none for a
 * new shop). The first rule that applies wins:
 *
 * 1. a shop in the ledger has this name;
 * 2. an entry the owner confirmed came from an image with this printed name;
 * 3. it is a new shop, in the words that were said.
 *
 * The owner's own name goes before the link, so an entry corrected from
 * "Repsol" to "Cepsa" never turns the next "Repsol" into "Cepsa". A name
 * inside another one is not enough: "Amazon Prime" is not "Amazon".
 */
async function findShop(
  comercio: string,
  userId: string,
): Promise<{ comercio: string; spellings: string[] }> {
  const shops = groupShops(await listUsedComercios(userId));
  const same = shops.get(shopKey(comercio));
  if (same) return same;

  const printed = normalizeMerchantName(comercio);
  const linked = printed
    ? await listComerciosByPrintedName(printed, userId)
    : [];
  const confirmed = linked.map(usableComercio).find(Boolean);
  if (confirmed) {
    return (
      shops.get(shopKey(confirmed)) ?? {
        comercio: confirmed,
        spellings: [confirmed],
      }
    );
  }

  return { comercio, spellings: [] };
}

const samePair = (a: Pair, b: Pair) =>
  foldName(a.tipo) === foldName(b.tipo) && foldName(a.que) === foldName(b.que);

/** Categoría and Qué, and whether the owner has to check them. */
async function filePair(
  { userId, accion, categoria }: SpokenInput,
  shop: { comercio: string; spellings: string[] },
): Promise<{ pair: Pair; doubt: boolean }> {
  const known = shop.spellings.length > 0;

  if (categoria) {
    const { pair, used } = categoria;
    if (!known) return { pair, doubt: !used };
    const usedThere = await listPairsAt(shop.spellings, userId);
    return { pair, doubt: !usedThere.some((there) => samePair(there, pair)) };
  }

  if (known) {
    const sameKind = await listLastEntriesAt(shop.spellings, userId, accion);
    const usual = usualPair(sameKind);
    if (usual) {
      // Fewer than half of its entries agree.
      return { pair: usual.item, doubt: usual.count * 2 < sameKind.length };
    }
    // Only used for the other kind, such as a first refund.
    const other = usualPair(await listLastEntriesAt(shop.spellings, userId));
    if (other) return { pair: other.item, doubt: true };
  }

  return {
    pair: {
      tipo: await otherExpensesCategory(userId),
      que: shop.comercio || NO_QUE,
    },
    doubt: true,
  };
}

export async function fileSpoken(input: SpokenInput): Promise<SpokenFiling> {
  const { userId, accion, pago, pagoHabitual } = input;
  const said = input.comercio.trim().slice(0, MAX_TEXT);
  const shop = said
    ? await findShop(said, userId)
    : { comercio: '', spellings: [] };
  const known = shop.spellings.length > 0;

  const [{ pair, doubt }, pagoAlli] = await Promise.all([
    filePair(input, shop),
    known && !pago
      ? listLastEntriesAt(shop.spellings, userId).then(usualPayment)
      : '',
  ]);
  const plataforma_pago = pago || pagoAlli || pagoHabitual;

  const review: SpokenDoubt[] = [];
  if (said && !known) review.push('comercio_nuevo');
  if (doubt) review.push('categoria');
  if (!pago && !pagoAlli) review.push('pago');
  // The app picked the account that stores half, so the owner checks it.
  if (!pago && shouldSplitTransaction(plataforma_pago, '', accion)) {
    review.push('compartido');
  }

  return {
    comercio: shop.comercio,
    tipo: pair.tipo,
    que: pair.que,
    plataforma_pago,
    review,
  };
}
