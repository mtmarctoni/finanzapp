# Search by tags, and a better search box

Date: 2026-12-19. Branch: `feat/search-by-tags`. This is "Part 2: search" of the
entry-fields roadmap (see `docs/entry-fields.md`).

## Why

The owner tags records ("Viaje", "Japón", "Regalos") and wants to get them back
by tag. Today that is only possible for one tag at a time, and only by tapping a
tag on a record. The search box also ignores tags, so typing "viaje" does not
find a record whose only mention of "viaje" is its tag.

While in this code, the search box gets two more fixes from the same roadmap
item: several words, and accents that do not matter.

## What the owner sees

### Records page (`/records`)

```
[ Buscar...                                   ]
[# Etiquetas (2)] [Gastos] [Ingresos] [Este mes] ... [Limpiar]
[# Viaje  x] [# Japón  x]      Coinciden: (Todas) Cualquiera
```

1. A new chip **"Etiquetas"** sits first in the filter row. It shows the number
   of selected tags when there are any ("Etiquetas (2)").
2. Tapping it opens a sheet, like the date sheet. The sheet lists every tag the
   owner has used, most used first, each with a tick box. A small field at the
   top narrows the list as the owner types (accents and case do not matter).
   "Aplicar" closes the sheet and applies the ticked tags. "Limpiar" unticks all.
3. Each selected tag shows as a chip with an x. The x removes only that tag.
4. When 2 or more tags are selected, a switch shows: **Todas** (default) or
   **Cualquiera**.
   - Todas: a record shows only when it has every selected tag. Each added tag
     makes the list shorter.
   - Cualquiera: a record shows when it has at least one selected tag. Each
     added tag makes the list longer.
5. The tag filter combines with the other filters (type, dates, search box) as
   today: all of them must hold.
6. Tapping a tag on a record still opens the list filtered by only that tag, as
   today.
7. "Limpiar" in the filter row also removes all tags and resets the switch.
8. The export button exports what the list shows, tags and switch included.
9. If the owner has no tags yet, the sheet says so in one line instead of an
   empty list.

### Search box (records page and recurring records page)

- It also searches the tag text. "viaje" finds a record tagged "Viaje".
- Several words: each word must appear somewhere in the record, in any field
  and any order. "mercadona enero" finds a Mercadona record with "enero" in its
  notes.
- Accents and case do not matter. "cafe" finds "Café", "nino" finds "Niño".
- The placeholder changes to "Buscar por texto o etiqueta...".

## Goals

- Filter records by one or more tags, with an all/any switch, default all.
- The search box searches tags, handles several words, and ignores accents.
- The recurring records page search follows the same three rules.
- Old links keep working: `/records?tag=Viaje` still shows the Viaje records.

## Non-goals

- Tag suggestions while typing in the search box (option B). The owner wants
  to look at it after this ships.
- A tag picker on the recurring records page. Its search box will find tags by
  text, which is enough for about 25 records.
- Searching by amount, or exact phrases in quotes.
- Renaming or merging tags.

## Anti-goals

- A tag filter that silently drops records because of spelling. The picker
  only offers tags as they are stored, so this cannot happen from the screen.
- A tag in the sheet that matches no record. The sheet lists only tags that
  records use, not tags that only recurring records use.
- A slower records page. The tag filter must keep using the existing GIN index.

## Approaches considered

- **A. "Etiquetas" chip and a sheet with all tags (chosen).** Shows every tag,
  works the same on phone and desktop, and matches the existing date sheet.
- **B. Suggestions while typing in the search box.** Fast when the owner
  remembers the tag name, but hides the full list and covers results on the
  phone. Deferred; it can be added on top of A without changes to A.
- **C. Both.** About twice the screen work. Deferred with B.

The owner picked A, with "all tags" as default and a switch for "any tag".

## How it works

### Page address (URL)

- Selected tags: the `tag` parameter, once per tag:
  `/records?tag=Viaje&tag=Jap%C3%B3n`. One `tag` is today's format, so old links
  and `tagHref()` keep working unchanged.
- The switch: `tagMatch=any`. It is absent for the default (all). A
  `tagMatch` with any other value counts as "all".
- Changing tags or the switch resets `page` to 1, like every other filter.

### Database query (`lib/entries/repo.ts`, `compileFilter`)

- `EntryFilter.tag?: string` becomes `tags?: string[]` plus
  `tagMatch?: 'all' | 'any'`.
- All: `tags @> $n::text[]`. Any: `tags && $n::text[]`. Both use the GIN index
  `idx_finance_entries_tags`.
- Empty tag list: no tag condition.
- Tags compare by exact stored spelling. Stored tags already use one spelling
  per owner (`normalizeTags`), and the picker offers those spellings.
- Limit: at most `MAX_TAGS` (20) tags from the URL; extra ones are ignored.

### Search box query (same function)

- Split the text on whitespace into words; drop empty ones; at most 8 words
  (builder's call on the exact cap).
- For each word, one condition: the word appears in at least one of the
  existing fields (`accion, que, tipo, plataforma_pago, detalle1, detalle2,
  quien`) or in the tag text (`array_to_string(tags, ' ')`). All word
  conditions must hold.
- Accents and case: fold both sides. Fold = lower case and replace accented
  letters with plain ones (á→a, é→e, í→i, ó→o, ú→u, ü→u, ñ→n, and the grave
  and circumflex forms). Do it with SQL `translate(lower(...), ...)` in one
  helper, so no database extension and no production migration are needed.
  The word is folded the same way in TypeScript, and LIKE wildcards are still
  escaped with `escapeLikePattern`.
- About 5,000 rows per owner: a full scan with `LIKE '%word%'` is fine. No new
  index.

### Callers to update

- `app/records/page.tsx`: read `tag` as a list (Next gives `string | string[]`)
  and `tagMatch`; pass both to the table and to the export link.
- `components/finance-table.tsx`, `lib/data.ts`, `lib/definitions.ts`
  (`GetEntriesOptions`), `app/api/entries/route.ts`: carry `tags` and
  `tagMatch` (`searchParams.getAll('tag')`).
- `app/api/export/route.ts` and `exportEntries`: same.
- `app/api/v1/entries/route.ts` has only `POST`, so it needs no change.
- `components/search-filter.tsx`: the chip, the sheet, the selected-tag chips
  and the switch. `tag` and `tagMatch` join `OWNED_PARAMS`. It needs the tag
  list: the records page (a server component) loads it and passes it as a
  prop. Use only the tags of `finance_entries` (my call: a tag that only a
  recurring record has would give an empty list). Add this as a new query or
  an option on `listUserTags`; the existing callers (the forms, and
  `app/api/v1/entries/route.ts`, which needs both sets to keep one spelling
  per tag) keep today's behaviour.
- `components/recurring-records.tsx`: the in-browser search uses the same
  word split and fold, and includes `record.tags`. Put the split and fold in
  a small shared helper (for example next to `tagKey` in
  `lib/entries/tags.ts`, which already folds accents) and test it.

### Found on the way: export of "Gastos" is empty

The records page sends the type chip ("Gasto") to the export as `tipo`, and the
export filters the `tipo` column (the category) by it. With the "Gastos" chip
on, the Excel has no rows. Fix it in its own `fix(records)` commit: send it as
`accion` and filter `accion` in the export.

## Tests

- Unit (`__tests__/lib/entries-repo.test.ts` style): SQL for all/any, empty
  list, several words, folding, tag text in search.
- Unit: the shared split-and-fold helper.
- Integration against the local database: a record tagged "Viaje" and
  "Japón" and one tagged only "Viaje"; all returns one, any returns both;
  "cafe" finds "Café"; "viaje" in the search box finds the tagged record.
- e2e (`e2e/entry-fields.spec.ts` or a new spec): open the sheet, tick two
  tags, see the list, flip the switch, remove one chip.

## Left to the builder

- The exact look of the sheet, the switch, and the chips, within the existing
  OLED glass style and the date sheet as model.
- The word cap, and the exact list of accented letters to fold.
- Commit split, following `AGENTS.md` (for example `feat(records)` for the
  tag filter, `feat(records)` for the search box, `fix(records)` for the
  export).

## Follow-ups shipped

A manual test of the deployed branch found four things. All four are done:

- The list rows show up to 3 tags per record and "+N" for the rest, as
  plain text (`components/records/row-tags.tsx`).
- The filter chips stay on one line from 1024 px wide: they scroll sideways
  and "Limpiar" stays at the end. At 1024 px the content is only 720 px wide,
  so no spacing change alone could fit all of them.
- The close button of every sheet is named "Cerrar" for screen readers.
- The search box suggests tags while typing (`suggestTags` and
  `dropTypedWord` in `lib/search-text.ts`). It follows the ARIA combobox
  pattern, so tests find it as a `combobox`, not a `searchbox`. Picked tags
  are compared by their exact spelling, like the tag filter itself.
