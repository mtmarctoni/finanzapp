/**
 * Text rules shared by the records search (in SQL), the recurring records
 * search (in the browser) and the tag filter in the page address.
 *
 * A search matches folded text: lower case and without accents, so "cafe"
 * finds "Café" and "exito" finds "ÉXITO".
 */

import { MAX_TAGS } from '@/lib/entries/tags';

const MAX_SEARCH_WORDS = 8;

/** Lower case, accents removed. */
export function foldText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** The folded words of a search box, empties dropped, at most {@link MAX_SEARCH_WORDS}. */
export function searchWords(input: string | null | undefined): string[] {
  return foldText(input ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, MAX_SEARCH_WORDS);
}

/** True when every word appears somewhere in the fields. True for no words. */
export function matchesSearch(
  fields: readonly (string | null | undefined)[],
  words: readonly string[],
): boolean {
  if (words.length === 0) return true;
  const haystack = foldText(fields.filter(Boolean).join(' '));
  return words.every((word) => haystack.includes(word));
}

/**
 * The `tag` parameters of a page address: trimmed, empties and exact
 * duplicates dropped, at most {@link MAX_TAGS}.
 */
export function parseTagParams(
  raw: string | readonly string[] | null | undefined,
): string[] {
  const list = typeof raw === 'string' ? [raw] : (raw ?? []);
  const tags: string[] = [];
  for (const value of list) {
    const tag = value.trim();
    if (tag && !tags.includes(tag)) tags.push(tag);
  }
  return tags.slice(0, MAX_TAGS);
}

export type TagMatch = 'all' | 'any';

/** `'any'` only for exactly `'any'`; everything else is the default `'all'`. */
export function parseTagMatch(raw: string | null | undefined): TagMatch {
  return raw === 'any' ? 'any' : 'all';
}

/**
 * Letters Postgres `translate()` maps to plain ones. The upper-case forms are
 * listed because `lower()` under the C collation folds only ASCII letters.
 */
export const SQL_FOLD_FROM = 'áàâäãéèêëíìîïóòôöõúùûüñçÁÀÂÄÃÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇ';
export const SQL_FOLD_TO = 'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc';

/** The SQL that folds `expr` the same way {@link foldText} does. */
export function foldSql(expr: string): string {
  return `translate(lower(${expr}), '${SQL_FOLD_FROM}', '${SQL_FOLD_TO}')`;
}

const MIN_SUGGEST_LENGTH = 2;
const MAX_SUGGESTIONS = 5;

/** The word being typed: the last word, or '' when the text ends in a space. */
function typedWord(text: string): string {
  if (/\s$/.test(text)) return '';
  return text.split(/\s+/).at(-1) ?? '';
}

/**
 * Tags to suggest while typing in the search box. The last word of `text` is
 * matched, folded, against the tag names: names that start with it first,
 * then names that contain it, each group in `tagOptions` order. Tags already
 * picked (compared exactly, as the URL stores them) are left out. At most
 * {@link MAX_SUGGESTIONS}; none for a word under {@link MIN_SUGGEST_LENGTH}
 * letters or when {@link MAX_TAGS} tags are already picked.
 */
export function suggestTags(
  text: string,
  tagOptions: readonly string[],
  selectedTags: readonly string[],
): string[] {
  if (selectedTags.length >= MAX_TAGS) return [];
  const word = foldText(typedWord(text));
  if (word.length < MIN_SUGGEST_LENGTH) return [];

  const starts: string[] = [];
  const contains: string[] = [];
  for (const tag of tagOptions) {
    if (selectedTags.includes(tag)) continue;
    const folded = foldText(tag);
    if (folded.startsWith(word)) starts.push(tag);
    else if (folded.includes(word)) contains.push(tag);
  }
  return [...starts, ...contains].slice(0, MAX_SUGGESTIONS);
}

/**
 * The search text without the word being typed, the other words kept and
 * single-spaced: "repsol but" gives "repsol".
 */
export function dropTypedWord(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!/\s$/.test(text)) words.pop();
  return words.join(' ');
}
