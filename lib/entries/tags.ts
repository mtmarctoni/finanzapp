/**
 * Rules for the free-form tags on entries and recurring records.
 *
 * Two tags are the same tag when they differ only in case, accents or
 * whitespace ("Viaje", "VIAJÉ", " viaje "). The first spelling wins, and a
 * spelling the user already has wins over a new one, so the tag list does not
 * fill up with near-duplicates.
 */

export const MAX_TAG_LENGTH = 40;
export const MAX_TAGS = 20;

/** The comparison key of a tag: trimmed, single-spaced, lower-case, no accents. */
export function tagKey(tag: string): string {
  return tag
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Cleans a list of tags: trims each one, drops empties, keeps the first
 * spelling of tags with the same key, and replaces a tag with the spelling in
 * `existing` that has the same key.
 *
 * Throws when a tag is longer than {@link MAX_TAG_LENGTH} characters or the
 * cleaned list has more than {@link MAX_TAGS} tags.
 */
export function normalizeTags(
  input: readonly string[] | null | undefined,
  existing: readonly string[] = [],
): string[] {
  const existingByKey = new Map<string, string>();
  for (const tag of existing) {
    const key = tagKey(tag);
    if (key && !existingByKey.has(key)) existingByKey.set(key, tag.trim());
  }

  const tags = new Map<string, string>();
  for (const raw of input ?? []) {
    const tag = raw.trim();
    if (!tag) continue;
    if (tag.length > MAX_TAG_LENGTH) {
      throw new Error('Etiqueta demasiado larga');
    }
    const key = tagKey(tag);
    if (!tags.has(key)) tags.set(key, existingByKey.get(key) ?? tag);
  }

  if (tags.size > MAX_TAGS) {
    throw new Error('Demasiadas etiquetas');
  }
  return [...tags.values()];
}
