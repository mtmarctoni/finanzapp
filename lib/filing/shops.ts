import { usableComercio } from '@/lib/filing/comercio';
import { mostUsed } from '@/lib/filing/most-used';
import { foldName } from '@/lib/filing/pairs';
import type { FiledEntry, UsedComercio } from '@/lib/filing/repo';
import { normalizeMerchantName } from '@/lib/merchants/normalize';

/** A shop in the ledger, with every way the owner has written it. */
export interface Shop {
  /** The spelling used most, then latest. */
  comercio: string;
  /** Every spelling, to look its entries up. */
  spellings: string[];
  veces: number;
}

/**
 * Two names of one shop have the same key. "24/7" has no normalised name, so
 * its own spelling is the key.
 */
export function shopKey(name: string): string {
  return normalizeMerchantName(name) || foldName(name);
}

/** The shops in the ledger by `shopKey`. */
export function groupShops(used: readonly UsedComercio[]): Map<string, Shop> {
  const shops = new Map<string, Shop>();
  for (const { comercio: spelling, veces } of used.toSorted(
    (a, b) => b.veces - a.veces || a.orden - b.orden,
  )) {
    const comercio = usableComercio(spelling);
    const key = shopKey(comercio);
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

/** How the owner files the shop: the pair used most, the latest on a tie. */
export function usualPair(
  entries: readonly FiledEntry[],
): { item: FiledEntry; count: number } | null {
  return mostUsed(entries, (entry) =>
    JSON.stringify([foldName(entry.tipo), foldName(entry.que)]),
  );
}

/** The Plataforma used most, the latest on a tie; `''` when there are none. */
export function usualPayment(entries: readonly FiledEntry[]): string {
  return (
    mostUsed(entries, (entry) => foldName(entry.plataforma_pago))?.item
      .plataforma_pago ?? ''
  );
}
