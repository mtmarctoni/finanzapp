import { usableComercio } from '@/lib/filing/comercio';
import { foldText } from '@/lib/search-text';

/**
 * The owner's own list of Categoría and Qué, which the reader picks from.
 *
 * Only these names are sent to the model: no amounts and no shops.
 */

/** Categoría and Qué, spelled as the owner spells them. */
export interface Pair {
  tipo: string;
  que: string;
}

/** How often one pair was used, as `listUsedPairs` counts it. */
export interface UsedPair extends Pair {
  /** Saved from a capture or a ticket photo, not typed. */
  deImagen: boolean;
  /** Comercio of those entries. Only filled in for `deImagen`. */
  comercio: string | null;
  veces: number;
  /** Place of the latest use among all entries: 1 is the latest of all. */
  orden: number;
}

/**
 * The prompt has room for this much (`lib/ai/prompts.ts`). The second limit
 * is what stops a few very long names from making it grow.
 */
export const MAX_PAIRS = 60;
export const MAX_LIST_CHARS = 1600;

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Compared without case, accents or extra spaces. */
export const foldName = (text: string) => oneLine(foldText(text));

/** One line of the list, as the model sees it and must copy it. */
export const pairLine = (pair: Pair) => oneLine(`${pair.tipo} > ${pair.que}`);

/**
 * The pairs to offer, most used first, then latest used.
 *
 * Entries from an image that name no usable Comercio are left out: until
 * December 2026 those held the shop in Qué, so their pair is not the
 * owner's. A line that does not fit is skipped, and shorter ones after it
 * still get in.
 *
 * The default limits are those of the prompt; a list that no model reads can
 * be longer.
 */
export function buildPairList(
  used: readonly UsedPair[],
  limits: { pairs: number; chars: number } = {
    pairs: MAX_PAIRS,
    chars: MAX_LIST_CHARS,
  },
): Pair[] {
  const totals = new Map<string, UsedPair>();
  for (const row of used) {
    if (row.deImagen && !usableComercio(row.comercio)) continue;
    if (!row.tipo.trim() || !row.que.trim()) continue;
    const key = JSON.stringify([row.tipo, row.que]);
    const total = totals.get(key);
    totals.set(key, {
      ...row,
      veces: row.veces + (total?.veces ?? 0),
      orden: Math.min(row.orden, total?.orden ?? row.orden),
    });
  }

  const pairs: Pair[] = [];
  const lines = new Set<string>();
  let chars = 0;
  for (const { tipo, que } of [...totals.values()].toSorted(
    (a, b) => b.veces - a.veces || a.orden - b.orden,
  )) {
    if (pairs.length === limits.pairs) break;
    const line = pairLine({ tipo, que });
    // Two spellings of one line: an answer could only ever match the first.
    if (lines.has(foldName(line))) continue;
    // Each line after the first also costs its line break.
    const cost = line.length + (pairs.length > 0 ? 1 : 0);
    if (chars + cost > limits.chars) continue;
    lines.add(foldName(line));
    chars += cost;
    pairs.push({ tipo, que });
  }
  return pairs;
}

/**
 * The pair the model picked, or `null` when its answer is not on the list.
 * The whole line is compared, never split at ">": a name may hold that sign.
 */
export function matchPair(clase: string, pairs: readonly Pair[]): Pair | null {
  const answer = foldName(clase);
  if (!answer) return null;
  return pairs.find((pair) => foldName(pairLine(pair)) === answer) ?? null;
}
