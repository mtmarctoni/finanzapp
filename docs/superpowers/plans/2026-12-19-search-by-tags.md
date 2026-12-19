# Search by tags Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Filter records by one or more tags (all/any), and make the search box search tags, several words and ignore accents.

**Architecture:** Pure text helpers (word split, accent fold, URL tag parsing) live in one new module used by the server query, the records page and the recurring page. `compileFilter` in `lib/entries/repo.ts` turns a tag list into `@>` (all) or `&&` (any) on the existing GIN index, and each search word into one folded `LIKE` group. The tag picker is a sheet in `components/search-filter.tsx`, fed by a new records-only tag query.

**Tech Stack:** Next.js (app router), TypeScript, PostgreSQL via `@neondatabase/serverless`, Jest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-19-search-by-tags-design.md`

## Global Constraints

- URL: one `tag` parameter per tag (`?tag=Viaje&tag=Jap%C3%B3n`); `tagMatch=any` for "any", absent for "all"; any other `tagMatch` value means "all".
- At most `MAX_TAGS` (20) tags from the URL, extra ones ignored; at most 8 search words, extra ones ignored.
- Default match is "all". The switch shows only with 2 or more selected tags.
- Tags compare by exact stored spelling. Search compares folded text (lower case, no accents).
- No database migration and no new extension.
- UI copy (Spanish, exact): chip "Etiquetas" / "Etiquetas (N)"; switch "Todas" / "Cualquiera"; search placeholder "Buscar por texto o etiqueta...".
- Commits follow `AGENTS.md`: conventional, mandatory scope, one logical change each. Never commit to `main`.
- pnpm only. No emojis.

## Review Focus

1. Upper-case accented text ("ÉXITO", "ÁLVARO"): Postgres `lower()` under the C collation folds only ASCII, so the SQL fold list must include upper-case accented letters too. Test in Task 2 and Task 7.
2. A search word with `%`, `_` or `\` ("50%"): must match literally, never as a wildcard. Test in Task 2.
3. A search box with only spaces, or a URL with `tag=` (empty): no condition added, no empty `LIKE '%%'`, no empty tag. Tests in Task 1 and Task 2.
4. Loading the tag list fails (database hiccup): the records page still renders, the sheet shows no tags. Test in Task 4.
5. Removing tags down to one while `tagMatch=any` is set: `tagMatch` is dropped, so the URL never carries a hidden switch. Test in Task 5.

---

### Task 0: Commit the design and this plan

- [ ] **Step 1: Commit**

```bash
git add docs/superpowers/specs/2026-12-19-search-by-tags-design.md docs/superpowers/plans/2026-12-19-search-by-tags.md
git commit -m "docs(plan): design and plan for search by tags"
```

---

### Task 1: Export follows the type chip (bug fix)

Today `app/records/page.tsx:59` sends the type chip as `tipo`, and the export filters the category column with it, so "Gastos" exports nothing.

**Files:**

- Modify: `app/records/page.tsx:54-59`, `app/api/export/route.ts:18-27`, `lib/entries/repo.ts` (`exportEntries` filter type)
- Test: `__tests__/api/export.test.ts`, `__tests__/lib/entries-repo.test.ts` (`describe('exportEntries')`)

**Interfaces:**

- Produces: `exportEntries(filter: { search?: string; accion?: string; from?: string; to?: string; tag?: string }, userId: string)` (`tipo` removed; Task 3 replaces `tag`).

- [ ] **Step 1: Write the failing tests**

In `entries-repo.test.ts`: `it('exports only the entries of the chosen type (accion)')` calls `exportEntries({ accion: 'Gasto' }, 'user-1')` and expects the SQL to contain `accion = $1`, not `tipo =`, and params `['Gasto', 'user-1']`.
In `export.test.ts`: update the call at line 44 to expect `{ search: 'gas', accion: 'Gasto', from: '', to: '', tag: 'GSX' }` when the request URL has `accion=Gasto`.

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm exec jest __tests__/api/export.test.ts __tests__/lib/entries-repo.test.ts`

- [ ] **Step 3: Implement**

The page sets `accion` (not `tipo`) on the export link when it is not `todos`; the route reads `accion`; `exportEntries` passes `accion` to `compileFilter`.

- [ ] **Step 4: Run them, expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -am "fix(records): export the records of the chosen type instead of none"
```

---

### Task 2: Text helpers

**Files:**

- Create: `lib/search-text.ts`
- Test: `__tests__/lib/search-text.test.ts`

**Interfaces:**

- Produces:
  - `MAX_SEARCH_WORDS = 8`
  - `foldText(text: string): string` — lower case, NFD, combining marks removed.
  - `searchWords(input: string | null | undefined): string[]` — split on whitespace, folded, empties dropped, first 8.
  - `matchesSearch(fields: readonly (string | null | undefined)[], words: readonly string[]): boolean` — true when every word is a substring of the folded, space-joined fields; true for no words.
  - `parseTagParams(raw: string | readonly string[] | null | undefined): string[]` — trims, drops empties, drops exact duplicates, first `MAX_TAGS` (from `lib/entries/tags.ts`).
  - `type TagMatch = 'all' | 'any'`; `parseTagMatch(raw: string | null | undefined): TagMatch` — `'any'` only for exactly `'any'`.
  - `SQL_FOLD_FROM` / `SQL_FOLD_TO` — equal-length strings for Postgres `translate()`; FROM covers `áàâäãéèêëíìîïóòôöõúùûüñç` and their upper-case forms, TO maps each to its lower-case plain letter.
  - `foldSql(expr: string): string` — returns `translate(lower(<expr>), '<FROM>', '<TO>')`.

- [ ] **Step 1: Write the failing tests**

```ts
expect(foldText('Café ÉXITO Niño')).toBe('cafe exito nino');
expect(searchWords('  Mercadona   enero ')).toEqual(['mercadona', 'enero']);
expect(searchWords('   ')).toEqual([]);
expect(searchWords('a b c d e f g h i j')).toHaveLength(8);
expect(matchesSearch(['Café Central', null, 'Viaje'], ['cafe', 'viaje'])).toBe(
  true,
);
expect(matchesSearch(['Café Central'], ['cafe', 'japon'])).toBe(false);
expect(matchesSearch(['x'], [])).toBe(true);
expect(parseTagParams(['Viaje', ' ', 'Viaje', 'Japón'])).toEqual([
  'Viaje',
  'Japón',
]);
expect(parseTagParams('Viaje')).toEqual(['Viaje']);
expect(parseTagParams(undefined)).toEqual([]);
expect(
  parseTagParams(Array.from({ length: 25 }, (_, i) => `t${i}`)),
).toHaveLength(20);
expect(parseTagMatch('any')).toBe('any');
expect(parseTagMatch('ANY')).toBe('all');
expect(parseTagMatch(null)).toBe('all');
expect(SQL_FOLD_FROM).toHaveLength(SQL_FOLD_TO.length);
// every FROM letter folds in TS to its TO letter, so SQL and TS agree:
[...SQL_FOLD_FROM].forEach((ch, i) =>
  expect(foldText(ch)).toBe(SQL_FOLD_TO[i]),
);
```

- [ ] **Step 2: Run, expect FAIL** — `pnpm exec jest __tests__/lib/search-text.test.ts`
- [ ] **Step 3: Implement `lib/search-text.ts`** per the Interfaces block. `foldText` may reuse the accent strip in `tagKey` (`lib/entries/tags.ts`) by extracting it; `tagKey` keeps its behaviour.
- [ ] **Step 4: Run, expect PASS**, plus `pnpm exec jest __tests__/lib/entries-tags.test.ts`
- [ ] **Step 5: Commit** — `git commit -m "feat(records): add shared helpers for word search and tag parameters"` (with `git add` of the two files and `lib/entries/tags.ts` if changed)

---

### Task 3: Query: several tags, all/any, and the new search

**Files:**

- Modify: `lib/entries/repo.ts` (`EntryFilter`, `compileFilter`, `findEntries`, `exportEntries`; add `listEntryTags`)
- Test: `__tests__/lib/entries-repo.test.ts`

**Interfaces:**

- Consumes: Task 2 `searchWords`, `foldSql`, `TagMatch`, `escapeLikePattern` (`lib/utils.ts`).
- Produces:
  - `EntryFilter.tag?: string` replaced by `tags?: string[]` and `tagMatch?: TagMatch`.
  - `exportEntries(filter: { search?; accion?; from?; to?; tags?: string[]; tagMatch?: TagMatch }, userId)`.
  - `listEntryTags(userId: string): Promise<string[]>` — distinct tags of `finance_entries` only, most used first, then alphabetical. `listUserTags` is unchanged.

- [ ] **Step 1: Write the failing tests** (replace the two existing single-tag tests)

- `it('requires every tag with @> when matching all')`: `tags: ['Viaje', 'Japón']`, no `tagMatch` → SQL contains `tags @> $1::text[]`, params start with `[['Viaje', 'Japón'], ...]`.
- `it('accepts any tag with && when matching any')`: `tagMatch: 'any'` → `tags && $1::text[]`.
- `it('adds no tag clause for an empty tag list')`: `tags: []` → SQL has no `tags @>` and no `tags &&`.
- `it('adds one folded condition per search word, tags included')`: `search: 'Café  enero'` → params contain `'%cafe%'` and `'%enero%'` in that order; SQL contains `translate(lower(array_to_string(tags, ' '))` and two `LIKE $` groups joined by `AND`.
- `it('escapes LIKE wildcards in a search word')`: `search: '50%'` → param `'%50\\%%'`.
- `it('adds no search clause for a blank search')`: `search: '   '` → SQL has no `LIKE`.
- `it('exports with the tag list and match')`: `exportEntries({ tags: ['A','B'], tagMatch: 'any' }, 'user-1')` → `tags && $1::text[]`, params `[['A','B'], 'user-1']`.
- `describe('listEntryTags')`: SQL reads `finance_entries` only (not `recurring_records`), `ORDER BY COUNT(*) DESC, tag ASC`, param `['user-1']`.

- [ ] **Step 2: Run, expect FAIL** — `pnpm exec jest __tests__/lib/entries-repo.test.ts`
- [ ] **Step 3: Implement.** Bind the tag list as one array parameter. For each word, one parenthesized group of `foldSql(col) LIKE $n` over `accion, que, tipo, plataforma_pago, detalle1, detalle2, quien` and `array_to_string(tags, ' ')`; the word is already folded by `searchWords`, then escaped, then wrapped in `%`.
- [ ] **Step 4: Run, expect PASS**; then `pnpm typecheck` shows errors only in the callers Task 4 fixes (note them).
- [ ] **Step 5: Commit** — `git commit -m "feat(records): filter by several tags and search words, tags and accents"`

---

### Task 4: Carry tags through the API, the table and the page

**Files:**

- Modify: `app/api/entries/route.ts`, `app/api/export/route.ts`, `lib/definitions.ts` (`GetEntriesOptions`), `lib/data.ts`, `components/finance-table.tsx`, `app/records/page.tsx`
- Test: `__tests__/lib/data.test.ts`, `__tests__/components/finance-table.test.tsx`, `__tests__/api/export.test.ts`, new `__tests__/app/records-page.test.tsx` (next to `new-page-receipt-params.test.tsx`)

**Interfaces:**

- Consumes: Task 2 `parseTagParams`, `parseTagMatch`; Task 3 `findEntries`, `exportEntries`, `listEntryTags`.
- Produces:
  - `GetEntriesOptions.tag` replaced by `tags?: string[]` and `tagMatch?: TagMatch`.
  - `FinanceTable` `searchParams.tag?: string | string[]`, plus `tagMatch?: string`.
  - `SearchFilter` gets a prop `tagOptions?: string[]` (used in Task 5).

- [ ] **Step 1: Write the failing tests**

- `data.test.ts`: `getFinanceEntries({ tags: ['A', 'B'], tagMatch: 'any' })` fetches a URL whose query has `tag=A&tag=B&tagMatch=any`; with `tagMatch: 'all'` the URL has no `tagMatch`.
- `finance-table.test.tsx`: update the `tag: 'GSX'` cases to `tag: ['GSX', 'Viaje']` and expect `getFinanceEntries` called with `tags: ['GSX', 'Viaje']`; a tag list still counts as a filter for the empty state.
- `export.test.ts`: URL `?tag=A&tag=B&tagMatch=any` → `exportEntries` called with `tags: ['A','B'], tagMatch: 'any'`.
- Records page: when `listEntryTags` rejects, the page still renders `SearchFilter` with `tagOptions={[]}`; when it resolves `['Viaje']`, `SearchFilter` receives `['Viaje']`; the export link carries every `tag` and `tagMatch=any`.

- [ ] **Step 2: Run, expect FAIL**
- [ ] **Step 3: Implement.** API routes use `searchParams.getAll('tag')` → `parseTagParams`, and `parseTagMatch(searchParams.get('tagMatch'))`. `lib/data.ts` appends one `tag` per tag and `tagMatch` only for `'any'`. The page gets the user with `getServerSession(authOptions)` and loads `listEntryTags` inside `try/catch` (fallback `[]`).
- [ ] **Step 4: Run, expect PASS**; `pnpm typecheck` clean.
- [ ] **Step 5: Commit** — `git commit -m "feat(records): pass several tags and the match mode from the URL to the list and export"`

---

### Task 5: The "Etiquetas" sheet, tag chips and the switch

**Files:**

- Modify: `components/search-filter.tsx`
- Test: `__tests__/components/search-filter.test.tsx` (the `describe('SearchFilter tag filter')` block)

**Interfaces:**

- Consumes: Task 2 `foldText`, `parseTagParams`, `parseTagMatch`; Task 4 `tagOptions` prop.

Behaviour (spec, "Records page" 1 to 9): the "Etiquetas" chip goes first in the filter row; the sheet is a `Dialog` built like the date sheet; ticking in the sheet changes only a draft until "Aplicar". `OWNED_PARAMS` gains `tagMatch`, and the `owned` key uses `getAll('tag')` for tags. Every URL change sets `page=1`. When fewer than 2 tags remain, `tagMatch` is deleted. "Limpiar" in the row deletes `tag` and `tagMatch`.

Accessible names (tests and e2e rely on them): chip button "Etiquetas" / "Etiquetas (2)"; dialog title "Etiquetas"; filter field label "Filtrar etiquetas"; one checkbox per tag, named by the tag; sheet buttons "Limpiar" and "Aplicar"; empty text "Aún no has usado etiquetas."; no match text "Ninguna etiqueta coincide."; each selected chip's remove button "Quitar etiqueta <tag>"; switch as a radio group named "Coincidir etiquetas" with radios "Todas" and "Cualquiera".

- [ ] **Step 1: Write the failing tests** (replace the old single-tag ones)

- `it('opens the sheet and applies the ticked tags')`: `tagOptions={['Viaje','Japón','Regalos']}`, click "Etiquetas", tick "Viaje" and "Japón", click "Aplicar" → last push has `tag=Viaje&tag=Jap%C3%B3n&page=1`.
- `it('narrows the list ignoring accents')`: type "japon" in "Filtrar etiquetas" → only the "Japón" checkbox is shown.
- `it('says so when there are no tags')`: `tagOptions={[]}` → "Aún no has usado etiquetas." is shown.
- `it('shows a chip per selected tag and removes only that one')`: URL `?tag=Viaje&tag=Japón` → chip button "Etiquetas (2)"; click "Quitar etiqueta Viaje" → push has `tag=Jap%C3%B3n` and no `Viaje`.
- `it('shows the switch only with two or more tags')`: one tag → no "Coincidir etiquetas"; two tags → present, "Todas" checked.
- `it('sets tagMatch=any with Cualquiera and drops it for Todas')`.
- `it('drops tagMatch when only one tag remains')`: URL `?tag=A&tag=B&tagMatch=any`, remove "A" → push has no `tagMatch`.
- `it('Limpiar removes every tag and the switch')`.
- `it('searches with the new placeholder')`: the search field has placeholder "Buscar por texto o etiqueta...".

- [ ] **Step 2: Run, expect FAIL** — `pnpm exec jest __tests__/components/search-filter.test.tsx`
- [ ] **Step 3: Implement** in `components/search-filter.tsx`, keeping the chip and sheet look of the date filter.
- [ ] **Step 4: Run, expect PASS**; `pnpm lint` and `pnpm typecheck` clean.
- [ ] **Step 5: Commit** — `git commit -m "feat(records): pick several tags in a sheet and choose all or any"`

---

### Task 6: Recurring records search uses the same rules

**Files:**

- Modify: `components/recurring-records.tsx:180-212`
- Test: new `__tests__/components/recurring/recurring-records-search.test.tsx`

**Interfaces:**

- Consumes: Task 2 `searchWords`, `matchesSearch`.

- [ ] **Step 1: Write the failing test** — render the list with two records (one named "Café Central" tagged `['Suscripción']`, one "Gimnasio"); typing "cafe" shows only the first; "suscripcion" shows only the first; "gimnasio cafe" shows none.
- [ ] **Step 2: Run, expect FAIL**
- [ ] **Step 3: Implement** — `bySearch` uses `matchesSearch([...the existing fields, ...record.tags], searchWords(search))`.
- [ ] **Step 4: Run, expect PASS**
- [ ] **Step 5: Commit** — `git commit -m "feat(recurring): search tags, several words and without accents"`

---

### Task 7: Real database and browser checks, docs

**Files:**

- Modify: `__tests__/integration/entry-fields-db.test.ts`, `e2e/entry-fields.spec.ts`, `docs/entry-fields.md`

- [ ] **Step 1: Integration tests** (in the existing `describeDb` block, same user setup): insert entry X tagged `['Viaje','Japón']` with `detalle1: 'ÉXITO café'` and entry Y tagged `['Viaje']`.
  - `findEntries({ tags: ['Viaje','Japón'] })` returns only X; with `tagMatch: 'any'` returns X and Y.
  - `search: 'exito cafe'` returns X; `search: 'japon'` returns X (tag text).
- [ ] **Step 2: Run against the local database** (see `docs/local-database.md`): `ENTRY_FIELDS_DB_TEST=1 pnpm exec jest __tests__/integration/entry-fields-db.test.ts` → PASS. If no local database is up, start it per that doc; do not point it at a remote one.
- [ ] **Step 3: e2e** — in `e2e/entry-fields.spec.ts`: the remove button is now "Quitar etiqueta <TAG>". Add: from `/records`, open "Etiquetas", tick TAG, "Aplicar" → URL has `tag=<TAG>` and the record is listed; clear it, type the tag text in "Buscar registros" and submit → the record is listed. Keep the phone-width overflow check.
- [ ] **Step 4: Run** `pnpm test:e2e e2e/entry-fields.spec.ts` → PASS.
- [ ] **Step 5: Docs** — add a short "Search" section to `docs/entry-fields.md`: what the search box matches, and the `tag` / `tagMatch` URL parameters.
- [ ] **Step 6: Full check** — `pnpm lint && pnpm typecheck && pnpm test` → all PASS.
- [ ] **Step 7: Commit** — `git commit -m "test(records): cover tag filter and search on a real database and in the browser"` (docs change as a separate `docs(records)` commit).
