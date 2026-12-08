# Entry Fields (Step A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give entries a named merchant field, tags, an optional number with its unit, and payment counters computed by the app, without rewriting any existing row.

**Architecture:** One additive migration. Pure helpers for tags, the number and the counter text; the SQL lives in `lib/entries/repo.ts` and `lib/entries/payments.ts`. The list endpoint returns each entry with its tags, dato and (when its recurring record counts payments) its counter, so the UI only renders.

**Tech Stack:** Next.js 16 (app router), PostgreSQL via `@vercel/postgres`, zod, react-hook-form, Jest, Playwright, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-08-entry-fields-design.md`

## Global Constraints

- Step A only adds. No statement in this plan updates or deletes an existing row of `finance_entries` or `recurring_records`, and nothing changes a stored `cantidad`.
- Columns `detalle1` and `detalle2` keep their names everywhere in code, SQL and the public API. Only UI labels change: "Nota" and "Comercio".
- `shouldSplitTransaction` and `lib/captures/**` are not modified.
- UI copy is Spanish. New labels, exactly: "Comercio", "Etiquetas", "Añadir dato", "Contar pagos", "Total del plan".
- Database work uses the local Docker database only (`pnpm db:start`, `pnpm db:migrate`). Never point anything at a host in `PROTECTED_DB_HOSTS`.
- pnpm only. Every commit passes commitlint (type + mandatory scope, see `AGENTS.md`); never `--no-verify`. No commit in this plan is a `BREAKING CHANGE`.
- `next dev` appends a generated block to `AGENTS.md`; run `git checkout -- AGENTS.md` before committing if it did.
- New UI follows the existing tokens and components (`Combobox`, `Field`, `CategoryTile`); the lime accent stays for the primary action only.
- Before each commit: `pnpm typecheck && pnpm lint` pass.

## Review Focus

1. Two recurring records with the same `name` and `accion`, both counting: each entry still gets one counter, not doubled numbers. (Task 6)
2. Two payments with the same `fecha`: they get consecutive, stable numbers, never the same one. (Task 6)
3. A save path that sends no `tags` or dato (quick-add sheet, AI text, capture confirm, an old client): saving or editing must not wipe the tags or dato the entry already has, and must not fail. (Task 3)
4. A number typed the Spanish way ("365,573") or a unit with no value: the first is stored as 365.573, the second stores no dato at all. (Task 2)
5. Tags typed with odd input: " Viaje ", "viaje" and "VIAJÉ" in one entry, an empty string, a 200-character string: one tag kept with the first spelling, empties dropped, the long one refused. (Task 2)

---

### Task 1: Schema

**Files:**

- Create: `db/migrations/20261208_add_entry_tags_dato_and_payment_counting.sql`
- Modify: `scripts/db/expected-schema.ts`
- Modify: `types/finance.ts`
- Test: `__tests__/scripts/db-expected-schema.test.ts` (existing, must pass)

**Interfaces:**

- Produces: columns `finance_entries.tags TEXT[] NOT NULL DEFAULT '{}'`, `finance_entries.dato_valor NUMERIC`, `finance_entries.dato_unidad VARCHAR(32)`, `recurring_records.tags TEXT[] NOT NULL DEFAULT '{}'`, `recurring_records.cuenta_pagos BOOLEAN NOT NULL DEFAULT false`, `recurring_records.plan_total NUMERIC`; index `idx_finance_entries_tags` (GIN on `tags`); constraint `finance_entries_dato_pair_check` (`(dato_valor IS NULL) = (dato_unidad IS NULL)`).
- Produces: in `types/finance.ts`, `Entry` gains `tags: string[]`, `dato_valor: number | string | null`, `dato_unidad: string | null`, `pago?: PaymentCount | null`; `RecurringRecord` gains `tags: string[]`, `cuenta_pagos: boolean`, `plan_total: number | string | null`; new export `type PaymentCount = { numero: number; pagado: number; total: number | null }`.

- [ ] **Step 1:** Write the migration. Every statement guarded (`ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, the constraint inside a `DO` block that checks `pg_constraint`), like `20260926_add_receipt_ingestion.sql`. Header comment: additive only, no backfill, and why.
- [ ] **Step 2:** Add its entry to `EXPECTED_SCHEMA` (columns, index, `finance_entries.finance_entries_dato_pair_check`).
- [ ] **Step 3:** Run `pnpm test -- __tests__/scripts/db-expected-schema.test.ts`. Expected: PASS.
- [ ] **Step 4:** Run `pnpm db:start && pnpm db:migrate && pnpm db:status`. Expected: the new migration applied, no missing objects. Run `pnpm db:migrate` again. Expected: nothing to apply, no error.
- [ ] **Step 5:** Update the types in `types/finance.ts`. Run `pnpm typecheck`; fix test fixtures that build an `Entry` or `RecurringRecord` by adding the new fields.
- [ ] **Step 6:** Commit: `feat(db): add tags, a measured number and payment counting columns`.

### Task 2: Tag and dato rules (pure)

**Files:**

- Create: `lib/entries/tags.ts`, `lib/entries/dato.ts`
- Test: `__tests__/lib/entries-tags.test.ts`, `__tests__/lib/entries-dato.test.ts`

**Interfaces:**

- Produces: `MAX_TAG_LENGTH = 40`, `MAX_TAGS = 20`.
- Produces: `tagKey(tag: string): string` (trim, collapse inner whitespace, lower-case, strip accents with `normalize('NFD')`).
- Produces: `normalizeTags(input: readonly string[] | null | undefined, existing: readonly string[] = []): string[]`. Trims, drops empties, dedupes by `tagKey` keeping the first spelling, and replaces a tag with the spelling in `existing` that has the same key. Throws `Error('Etiqueta demasiado larga')` over 40 characters and `Error('Demasiadas etiquetas')` over 20.
- Produces: `parseDato(valor: unknown, unidad: unknown): { dato_valor: number; dato_unidad: string } | null`. `valor` may be a number or a string with a comma or dot decimal. Returns `null` when either part is missing or blank or the number is not finite; unit trimmed, max 32 characters (longer throws `Error('Unidad demasiado larga')`).
- Produces: `formatDato(valor: number | string | null, unidad: string | null): string | null`, e.g. `"172 km"`, `"365,573 kWh"` (es-ES grouping, up to 3 decimals, no trailing zeros).

- [ ] **Step 1:** Write failing tests:

```ts
expect(normalizeTags(['  Viaje  ', 'viaje', 'VIAJÉ', '', 'GSX'])).toEqual([
  'Viaje',
  'GSX',
]);
expect(normalizeTags(['viaje barcelona'], ['Viaje Barcelona'])).toEqual([
  'Viaje Barcelona',
]);
expect(normalizeTags(undefined)).toEqual([]);
expect(() => normalizeTags(['x'.repeat(41)])).toThrow(
  'Etiqueta demasiado larga',
);
expect(() =>
  normalizeTags(Array.from({ length: 21 }, (_, i) => `t${i}`)),
).toThrow('Demasiadas etiquetas');

expect(parseDato('365,573', ' kWh ')).toEqual({
  dato_valor: 365.573,
  dato_unidad: 'kWh',
});
expect(parseDato(172, 'km')).toEqual({ dato_valor: 172, dato_unidad: 'km' });
expect(parseDato('', 'km')).toBeNull();
expect(parseDato('12', '')).toBeNull();
expect(parseDato('abc', 'km')).toBeNull();
expect(formatDato('365.573', 'kWh')).toBe('365,573 kWh');
expect(formatDato(172, 'km')).toBe('172 km');
expect(formatDato(null, null)).toBeNull();
```

- [ ] **Step 2:** Run `pnpm test -- __tests__/lib/entries-tags.test.ts __tests__/lib/entries-dato.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 3:** Implement both files.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(entries): add the rules for tags and a measured number`.

### Task 3: Reading and writing the new fields

**Files:**

- Modify: `lib/entries/repo.ts`, `app/api/entries/route.ts`, `app/api/entries/[id]/route.ts`, `app/api/entries/[id]/duplicate/route.ts`, `lib/data.ts`, `lib/definitions.ts`
- Test: `__tests__/lib/entries-repo.test.ts`, `__tests__/api/entries.test.ts`, `__tests__/integration/entry-fields-db.test.ts` (new, same opt-in pattern as `captures-db.test.ts`)

**Interfaces:**

- Consumes: `normalizeTags`, `parseDato` (Task 2).
- Produces: `EntryInput` gains `tags?: string[]`, `dato_valor?: number | null`, `dato_unidad?: string | null`. `Entry` in the repo gains `tags`, `dato_valor`, `dato_unidad`.
- Produces: `EntryFilter.tag?: string`; `compileFilter` adds `tags @> ARRAY[$n]::text[]`. `GET /api/entries?tag=...` and `GetEntriesOptions.tag` pass it through.
- Produces: `listUserTags(userId: string): Promise<string[]>` in `lib/entries/repo.ts`: distinct tags over the user's entries and recurring records, most used first.
- Behaviour: `insertEntry` stores `normalizeTags(data.tags, await listUserTags(userId))` and the dato pair. `updateEntryById` keeps the stored tags when `data.tags` is `undefined`, and keeps the stored dato when both dato fields are `undefined`; an explicit `[]` clears tags and explicit `null`s clear the dato.
- Behaviour: `findEntries`, the single-entry GET and the duplicate route select and copy `tags`, `dato_valor`, `dato_unidad`.

- [ ] **Step 1:** Write failing unit tests in `entries-repo.test.ts` (mocked pool, as the file already does): the `tag` filter adds `tags @> ARRAY[$n]::text[]` with the tag as a bound parameter, never spliced into the SQL; the list SELECT names the three new columns.
- [ ] **Step 2:** Write failing integration tests in `entry-fields-db.test.ts`:
  - insert with `tags: ['Viaje Amsterdam']`, then insert with `tags: ['viaje amsterdam']`: both rows read back `['Viaje Amsterdam']`;
  - `updateEntryById` without `tags` or dato fields leaves a stored `['GSX']` and `172 km` untouched (Review Focus 3);
  - `updateEntryById` with `tags: []` and `dato_valor: null, dato_unidad: null` clears them;
  - `findEntries({ tag: 'GSX', ... })` returns only the tagged row;
  - duplicating a row copies its tags and dato.
- [ ] **Step 3:** Run both test files. Expected: unit tests FAIL; integration tests FAIL when `POSTGRES_URL` points at the local database (they skip without it).
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** Run them again, plus `pnpm test -- __tests__/api/entries.test.ts`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(entries): store and filter by tags and store a measured number`.

### Task 4: Options and hints

**Files:**

- Modify: `lib/server-data.ts` (`getFormOptions`, `getEntryHints`)
- Test: `__tests__/lib/server-data.test.ts`, `__tests__/lib/entry-hints.test.ts`

**Interfaces:**

- Consumes: `listUserTags` (Task 3).
- Produces: `getFormOptions` result gains `comercio: string[]` (distinct non-empty `detalle2`, most used first, leaving out values matching `^-?[0-9]+([.,][0-9]+)?$`), `tags: string[]`, `dato_unidad: string[]` (distinct units, most used first).
- Produces: `EntryHints.byQue[que]` gains `dato_unidad: string | null`: the unit on the most recent entry with that `que`, `null` when it had none.
- `/api/options` already spreads both; no route change.

- [ ] **Step 1:** Write failing tests: the comercio query excludes numeric-only values (assert the regex condition is in the SQL and that mocked rows map to `comercio`); `byQue['gasolina']` carries `dato_unidad: 'km'` from the mocked row.
- [ ] **Step 2:** Run `pnpm test -- __tests__/lib/server-data.test.ts __tests__/lib/entry-hints.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Keep one query per field, as the file's comment requires.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(entries): offer merchants, tags and units from the ledger`.

### Task 5: Recurring records carry tags and the counting settings

**Files:**

- Modify: `lib/recurringActions.ts`, `app/api/recurring/route.ts`, `components/recurring/types.ts`, `components/recurring/record-form.tsx`, `components/recurring/record-detail-panel.tsx`
- Create: `components/tag-input.tsx`
- Test: `__tests__/lib/recurring-actions.test.ts`, `__tests__/components/tag-input.test.tsx`, the existing recurring form test under `__tests__/components/`

**Interfaces:**

- Consumes: `normalizeTags` (Task 2), `/api/options` `tags` (Task 4).
- Produces: `TagInput({ value: string[], onChange: (tags: string[]) => void, suggestions: string[], id?: string })`. Chips with a remove button each (`aria-label="Quitar etiqueta <tag>"`); Enter or comma adds; typing filters `suggestions`; adding goes through `normalizeTags(next, suggestions)`.
- Produces: `RecurringRecord` (in `lib/recurringActions.ts`) and `RecurringFormData` gain `tags: string[]`, `cuenta_pagos: boolean`, `plan_total` (`number | null` on the record, `string` in the form). The API route reads them from the body on POST and PUT; `plan_total` blank or not a positive number is stored as `NULL`.
- Behaviour: `generateFinanceEntries` copies the record's `tags` into each generated entry. It still copies `detalle1`/`detalle2` as today.
- UI: the form relabels its two detail fields "Nota" and "Comercio", and adds "Etiquetas" (`TagInput`), a "Contar pagos" switch and, only when it is on, "Total del plan" (optional, euros).

- [ ] **Step 1:** Write failing tests: `TagInput` adds on Enter and on comma, reuses a suggestion's spelling, removes a chip; `generateFinanceEntries` passes the record's tags in the INSERT parameters; POST with `plan_total: ''` stores `null`.
- [ ] **Step 2:** Run the three test files. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(recurring): add tags and payment counting to recurring records`.

### Task 6: Counted payments

**Files:**

- Create: `lib/entries/payments.ts`
- Modify: `lib/entries/repo.ts` (`findEntries`), `app/api/entries/[id]/route.ts`
- Test: `__tests__/lib/entries-payments.test.ts`, `__tests__/integration/entry-fields-db.test.ts`

**Interfaces:**

- Consumes: `PaymentCount` (Task 1).
- Produces: `findPaymentCounts(entryIds: readonly string[], userId: string, db?: Queryable): Promise<Map<string, PaymentCount>>`. One query. An entry counts for a recurring record when `finance_entries.que = recurring_records.name`, the `accion` is the same, the user is the same and `cuenta_pagos` is true. Matching is by `EXISTS`/grouped record, so several records with the same name and accion do not multiply rows; `total` is the largest non-null `plan_total` among them. `numero` is `ROW_NUMBER()` and `pagado` a running `SUM` over `PARTITION BY que, accion ORDER BY fecha, created_at, id`, computed over all the user's matching entries and then narrowed to `entryIds`. Each entry adds its whole payment: `cantidad * 2` when `accion = 'Gasto'` and (`LOWER(plataforma_pago) = 'joyntlanda'` or `detalle1 ILIKE '%joyntlanda%'`), else `cantidad`. Say in a comment that this SQL mirrors `shouldSplitTransaction` and must change with it.
- Produces: `paymentLabel(pago: PaymentCount): string`: `"Pago 12 · 424,80 € de 1.750,00 €"` with a total, `"Pago 39 · 19.222,47 € pagados"` without; and `paymentRemaining(pago): number | null` (`total - pagado`, never below 0, `null` without a total). Uses `formatCurrency`.
- Behaviour: `findEntries` and the single-entry GET attach `pago` to each entry (`null` when it does not count).

- [ ] **Step 1:** Write failing unit tests for `paymentLabel` and `paymentRemaining` with the two strings above (use whatever `formatCurrency(424.8)` and `formatCurrency(1750)` return, asserted through the function, not hard-coded spacing).
- [ ] **Step 2:** Write failing integration tests, each on its own Qué:
  - twelve `Gasto` entries of 17.70 on platform `Joyntlanda`, one per month, record `cuenta_pagos` on with `plan_total` 1750: the twelfth has `{ numero: 12, pagado: 424.8, total: 1750 }` and the first `{ numero: 1, pagado: 35.4, total: 1750 }`;
  - an `Ingreso` with the same Qué in the middle is not numbered and not added;
  - two entries with the same `fecha` get numbers 1 and 2 (Review Focus 2);
  - two recurring records with the same name and accion, both counting: still one counter per entry, numbers 1..n (Review Focus 1);
  - `cuenta_pagos` off: `pago` is `null`;
  - another user's entries with the same Qué are not counted.
- [ ] **Step 3:** Run `pnpm test -- __tests__/lib/entries-payments.test.ts __tests__/integration/entry-fields-db.test.ts`. Expected: FAIL.
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** Run again. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(entries): count the payments of a recurring record`.

### Task 7: The edit form

**Files:**

- Modify: `components/finance-form.tsx`, `lib/actions.ts` (only if `EntryInput` needs passing through), `app/edit/[id]/page.tsx` if it maps the entry by hand
- Test: `__tests__/components/finance-form-shared.test.tsx` and the other finance-form tests in `__tests__/components/`

**Interfaces:**

- Consumes: `TagInput` (Task 5), `parseDato` (Task 2), options `comercio`, `tags`, `dato_unidad` and `hints.byQue[...].dato_unidad` (Task 4), `EntryInput` fields (Task 3).
- UI:
  - `detalle1` label stays "Nota". `detalle2` label becomes "Comercio" and its control a `Combobox` over `options.comercio`, free text allowed, like Qué.
  - "Etiquetas": `TagInput` bound to a new `tags` form value.
  - Dato: a button "Añadir dato" that reveals a number input (`inputMode="decimal"`, accepts a comma) and a unit `Combobox` over `options.dato_unidad`. It is revealed without a tap when the entry being edited has a dato, or when the chosen Qué has `hints.byQue[que.toLowerCase()].dato_unidad`; in the second case the unit is prefilled and the value left empty. Hiding it again clears both.
  - On submit: `tags`, and `parseDato(valor, unidad)` spread into the payload, or `dato_valor: null, dato_unidad: null` when it returns `null`.
- The split logic, the amount, date handling and receipt provenance are untouched.

- [ ] **Step 1:** Write failing tests: the label "Comercio" exists and "Nota 2" does not; choosing a Qué whose hint has unit `km` shows the dato inputs with `km` selected; submitting "172" + `km` calls `createEntry` with `dato_valor: 172, dato_unidad: 'km'`; submitting with the dato hidden sends both as `null`; editing an entry with tags `['GSX']` shows the chip and submits `tags: ['GSX']`; an ordinary new entry renders no dato inputs (anti-goal: no extra visible fields).
- [ ] **Step 2:** Run `pnpm test -- __tests__/components/finance-form`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run again. Expected: PASS, including the existing split tests unchanged.
- [ ] **Step 5:** Commit: `feat(entries): add merchant, tags and a measured number to the edit form`.

### Task 8: Showing it in Registros

**Files:**

- Modify: `components/records/record-detail-sheet.tsx`, `components/records/record-list.tsx`, `components/finance-table.tsx`, `components/search-filter.tsx`, `app/records/page.tsx`, `app/api/export/route.ts`, `components/analytics/tipo-entries-table.tsx`, `components/analytics/TopTransactionsTable.tsx`, `components/recurring-records.tsx`
- Create: `components/tag-chip.tsx`
- Test: the existing tests for these components under `__tests__/components/`, `e2e/entry-fields.spec.ts` (new)

**Interfaces:**

- Consumes: `formatDato` (Task 2), `paymentLabel`, `paymentRemaining` (Task 6), `tag` filter (Task 3).
- Produces: `TagChip({ tag: string, href?: string })`; with `href` it is a link.
- UI:
  - Every "Detalle 1" / "Detalle 2" / "Detalle1" / "Detalle2" label or header (detail sheet, desktop table, analytics tables, recurring list, export columns) becomes "Nota" / "Comercio". Check with `grep -rn -i "detalle ?[12]" components app --include='*.tsx' --include='*.ts'`: only identifiers may remain, no visible text.
  - Detail sheet: after "Comercio", rows "Dato" (only when set, `formatDato`), "Pagos" (only when `entry.pago`, `paymentLabel`; with a total a second line "Quedan <amount>"), "Etiquetas" (only when any, as `TagChip` links to `/records?tag=<encoded>`).
  - Mobile row (`RecordRow`): the subtitle appends the payment number ("Pago 12") and the dato when present; tags are not shown on the row.
  - Desktop table: no new columns; the Nota cell shows the dato and "Pago 12" after the note when present.
  - `app/records/page.tsx` reads `tag` from the search params and passes it to the table and to the export link. `SearchFilter` shows the active tag as a removable chip (`aria-label="Quitar filtro de etiqueta"`) that drops `tag` and resets `page`.
  - Export: columns "Nota", "Comercio", then "Etiquetas" (joined with ", "), "Dato", "Unidad"; `exportEntries` accepts `tag`.

- [ ] **Step 1:** Write failing component tests: the sheet shows "Comercio" and not "Detalle 2"; with `pago: { numero: 12, pagado: 424.8, total: 1750 }` it shows the label and "Quedan"; with `dato_valor: '172', dato_unidad: 'km'` it shows "172 km"; with no dato, pago or tags none of the three rows render; a tag chip links to `/records?tag=GSX`; `SearchFilter` with `?tag=GSX` renders the removable chip.
- [ ] **Step 2:** Run `pnpm test -- __tests__/components`. Expected: the new assertions FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `pnpm test`. Expected: PASS.
- [ ] **Step 5:** Write `e2e/entry-fields.spec.ts`: sign in as the test user, create an entry with Comercio "Vorwerk", tag "Prueba e2e" and dato 172 km, open it in Registros, see the three, tap the tag, see the list filtered with the chip, remove the chip. Delete the entry at the end, as `e2e/captures.spec.ts` cleans up.
- [ ] **Step 6:** Run `pnpm test:e2e -- e2e/entry-fields.spec.ts` against the local database. Expected: PASS.
- [ ] **Step 7:** Commit: `feat(ui): show the merchant, tags, number and payment count in Registros`.

### Task 9: Public API, AI wording and docs

**Files:**

- Modify: `lib/api-validation.ts`, `app/api/v1/entries/route.ts`, `lib/ai/prompts.ts` (`SCHEMA_CONTEXT` only), `docs/public-entry-api.md`, `AGENTS.md` (nothing unless a new script was added), `README.md` if it lists the entry fields
- Create: `docs/entry-fields.md`
- Test: `__tests__/api/v1/` entries test, `__tests__/lib/receipt-prompt.test.ts` (must stay green)

**Interfaces:**

- Consumes: `normalizeTags`, `parseDato`, `MAX_TAG_LENGTH`, `MAX_TAGS` (Task 2), `listUserTags` (Task 3).
- `CreateEntrySchema` gains `tags: z.array(z.string().max(40)).max(20).optional()`, `dato_valor: z.number().finite().optional().nullable()`, `dato_unidad: z.string().trim().min(1).max(32).optional().nullable()`, and a refinement: both dato fields or neither (message `dato_valor and dato_unidad must be sent together`). The route stores tags through `normalizeTags(tags, existing)` and returns the three fields in `RETURNING`.
- `SCHEMA_CONTEXT`: `detalle1` described as "Optional free note", `detalle2` as "Merchant or counterparty (optional)". `buildReceiptParseSystemPrompt` is not touched.
- `docs/entry-fields.md`: the field table from the spec, how the counter is computed, that Step B (moving old entries) is pending and what it will do, in the plain style of `docs/screenshot-capture.md`.

- [ ] **Step 1:** Write failing tests: a POST with `tags` and both dato fields returns them; `dato_valor` without `dato_unidad` is a 400 with the message above; a POST without any of them still returns 201 with `tags: []`.
- [ ] **Step 2:** Run the v1 entries test. Expected: FAIL.
- [ ] **Step 3:** Implement the validation, the route and the prompt wording.
- [ ] **Step 4:** Run `pnpm test`. Expected: PASS.
- [ ] **Step 5:** Write the docs. Run `pnpm exec prettier --check docs`.
- [ ] **Step 6:** Commit code as `feat(entries): accept tags and a measured number in the public API`, docs as `docs(docs): describe the entry fields and the pending data move`.

### Task 10: Whole-branch check

- [ ] **Step 1:** Run `pnpm typecheck && pnpm lint && pnpm test`. Expected: all pass.
- [ ] **Step 2:** Run `pnpm db:reset && pnpm test:e2e` on the local database. Expected: all pass.
- [ ] **Step 3:** Prove nothing existing was rewritten: on the local database, before and after exercising the app without creating or editing entries (open Registros, a detail sheet, the recurring page, turn "Contar pagos" on for one seed record), compare `SELECT COUNT(*), SUM(cantidad), MD5(STRING_AGG(id || COALESCE(detalle1,'') || COALESCE(detalle2,'') || cantidad::text, '' ORDER BY id)) FROM finance_entries`. Expected: identical.
- [ ] **Step 4:** `git status` clean apart from intended files; `git checkout -- AGENTS.md` if `next dev` touched it.
