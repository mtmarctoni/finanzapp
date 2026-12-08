# Entry fields: one meaning per field

Part 1 of 4. The later parts (search, a real "shared" switch, smarter
screenshot captures) each get their own design and build on this one.

## Why

The owner files every entry with a private convention the app does not know:

- `detalle2` ("Nota 2") holds the merchant on most entries (Eroski, KFC,
  Mercadona), and a typed number on a few (kWh of a power bill, total paid on
  the mortgage).
- `detalle1` ("Nota") holds a free note, a repeated label that is really a tag
  ("viaje amsterdam", "cena balonmano"), a hand-typed counter ("Pago 12
  Thermomix 439,2/1750"), a number (km ridden), and the word "joyntlanda"
  that switches on the shared-account split.

Because a field can mean several things, the app cannot fill entries in for
the owner, sum the numbers, or group by trip. Hand-typed counters also drift:
the December 2026 Thermomix entry was generated as "Pago X" and has to be
fixed by hand every month.

The app serves one person and their household. Saving an entry fast is the
main goal; more structure is welcome only where it costs no typing.

## Goals

- The merchant has a named field.
- A measured number (km, kWh) is stored as a number with its unit, and takes
  no space on entries that have none.
- Counters and running totals of repeated payments are worked out by the app,
  never typed.
- An entry can carry tags, and the list can be filtered by one.
- Nothing already in the ledger changes. Moving old entries to the new layout
  is a separate, later step (see "Two steps").

## Non-goals

- Renaming database columns. `detalle1` and `detalle2` keep their names, so
  the Shortcut, the public API and the recurring records keep working.
- Charts or statistics on the numbers. They are stored so that a later change
  can add them.
- Search changes (several words, accents, more filters): part 2.
- Replacing the "joyntlanda" word with a switch: part 3. The split rule
  (`shouldSplitTransaction`) is not touched here.
- Screenshot captures: part 4. They keep writing what they write today.
- Rewriting old entries: Step B, with its own design.

## Anti-goals

- A form with more visible fields than today for an ordinary entry.
- Any existing row changed by Step A. It only adds columns.
- A stored amount (`cantidad`) changed by this work. Not one.

## Constraints

- Production data is precious. `.env.local` points at the local Docker
  database only, and scripts refuse hosts in `PROTECTED_DB_HOSTS` when run
  non-interactively (`docs/local-database.md`). The owner runs anything
  against production themselves.
- Schema changes go in a dated, re-runnable file in `db/migrations/`.
- Entries are not linked to the recurring record that generated them; the
  only link is `finance_entries.que = recurring_records.name`.

## Approaches

**Where the merchant lives**

1. Relabel `detalle2` as "Comercio" and, in Step B, move the few non-merchant
   values out. Chosen: the owner confirms it is the merchant on most entries
   and a number on a few kinds only.
2. Add a new merchant column and copy the merchants into it. Rejected: it
   rewrites most of the ledger and leaves `detalle2` without a meaning.

**Numbers on an entry**

1. One value and one unit per entry, plus counters worked out by the app.
   Chosen. Looking at the data, the entries that seemed to need two numbers
   (mortgage: payment number and total paid; Thermomix: payment number, paid
   and plan total) hold only numbers the app can compute. What is left (km,
   kWh) is one number per entry.
2. A list of named numbers per entry (JSON). Rejected for now: more form and
   more code for a case that does not exist once counters are computed. The
   chosen columns do not block adding it later.
3. No code: always write "172 km" in the note. Rejected: this habit already
   drifted into two layouts (number in Nota for fuel, in Nota 2 for power),
   and free text cannot be summed reliably.

**Tags**

1. A text array column on the entry with a GIN index. Chosen: one user, a few
   thousand rows, no tag needs a colour or a description.
2. `tags` and `entry_tags` tables. Rejected: joins and management screens for
   nothing the owner asked for.

## Design

### Fields after this change

| Form label | Column(s)                   | Meaning                             |
| ---------- | --------------------------- | ----------------------------------- |
| Nota       | `detalle1`                  | Free note. Still triggers the split |
| Comercio   | `detalle2`                  | The merchant                        |
| Etiquetas  | `tags` (new)                | Zero or more tags                   |
| Dato       | `dato_valor`, `dato_unidad` | Optional measured number and unit   |

Everything else (Qué, Categoría, Plataforma, Quién, importe, fecha) is
unchanged. Wherever the UI says "Detalle 1", "Detalle 2" or "Nota 2" (form,
table headers, detail sheet, recurring form, export headers) it says "Nota"
and "Comercio".

### Schema

One migration:

- `finance_entries.tags TEXT[] NOT NULL DEFAULT '{}'`, GIN index.
- `finance_entries.dato_valor NUMERIC` and `dato_unidad VARCHAR(32)`, both
  null or both set (CHECK).
- `recurring_records.tags TEXT[] NOT NULL DEFAULT '{}'`, copied to each
  generated entry.
- `recurring_records.cuenta_pagos BOOLEAN NOT NULL DEFAULT false` and
  `plan_total NUMERIC` (null when the plan has no known end).

Tags are stored trimmed, without empty or repeated values. Two tags that
differ only in case or accents are the same tag; the first spelling saved is
the one kept.

### Comercio

A combobox like Qué, offering the owner's existing `detalle2` values, most
used first. Free text is allowed. No link to the `merchants` table yet; that
is part 4.

### Dato

- Hidden by default. The form shows a small "Añadir dato" control; opening it
  gives a number input and a unit combobox offering the units already used.
- When the chosen Qué had a dato on its most recent entry, the field opens by
  itself with that unit and an empty value. `getEntryHints` already returns
  the last category and platform per Qué; it gains the last unit.
- Lists and the detail sheet show it only when set, as "172 km".
- An entry that has a dato opens in the edit form with the field visible.

### Counted payments

For a recurring record with `cuenta_pagos` on, every entry with the record's
`name` as its `que` and the record's `accion` shows, in the detail sheet and
on its list row (an `Ingreso` filed under the same Qué, such as a refund, is
not a payment and is left out):

- its payment number: how many such entries have a `fecha` up to and
  including its own;
- the total paid up to it, counting whole payments: an entry stored as the
  owner's half of a shared payment counts double, the same rule the duplicate
  check uses (`lib/receipts/dedupe.ts`);
- when `plan_total` is set, "439,20 de 1.750 €" and what is left.

Example: "Pago 12 · 424,80 € de 1.750 €". Nothing is stored; it is computed
when shown.

No starting point is stored: the owner confirmed that every payment is in the
ledger, so the count and the sum of the entries are the truth.

### Tags

- A chip input in the edit form and the recurring form, suggesting existing
  tags while typing.
- Chips on the detail sheet and, space allowing, on list rows.
- Tapping a chip opens Registros filtered to that tag, with the filter shown
  and removable. The entry list endpoint and `lib/entries/repo.ts` gain a
  `tag` filter.

### Public API and export

`POST /api/v1/entries` accepts optional `tags` (array of strings),
`dato_valor` and `dato_unidad`. `detalle1` and `detalle2` are unchanged.
`docs/public-entry-api.md` describes `detalle2` as the merchant. The export
includes the new columns.

### Two steps: the ground first, old data later

**Step A, this design: prepare the ground.** The schema change is additive
(new columns with defaults), and the app learns the new fields, the counters
and the tags. No existing row is rewritten: old entries keep their typed notes
exactly as they are, with the new fields empty. New entries can use the new
layout from the first day.

This also gives a free check before any old data moves. Once the owner turns
on "Contar pagos" for a recurring record, each old entry shows the computed
payment number and total next to the note typed by hand ("Pago 12 Thermomix
439,2/1750"), so the two can be compared on real data.

**Step B, later, with its own design: move the old entries.** Out of scope
here. Nothing in Step A depends on it. What is already decided about it:

- The spreadsheet in the repo (`db/import-finanzapp.csv`) is stale and is not
  a source for any rule. The owner has since corrected the entries it showed
  as inconsistent.
- It starts with a read-only report (SELECT only) that the owner runs against
  production: which shapes the two notes take, with counts and examples. The
  rules are written from that report.
- The move is rehearsed on a copy of production restored locally, and checked
  there: same number of rows, same sum of `cantidad`, and every changed row
  listed with its old and new values for the owner to read.
- On production it keeps the old values of every changed row in a backup
  table, runs in one transaction, never changes `cantidad`, and can be undone
  from the backup.
- It includes the recurring records' own `detalle1`/`detalle2`, which
  `generateFinanceEntries` copies into every new entry (the source of "Pago
  X"), and turning old repeated notes into tags the owner picks.

Until Step B, some old entries still hold a number in Comercio. The Comercio
suggestions leave out values that are only a number.

## Left to the builder

- Layout of the new controls in the edit form, and whether the quick-add
  sheet gets Comercio and tags. It must not gain a required step.
- How list rows fit tags, the dato and the counter on a phone.
- Commit split and types, following `AGENTS.md`.

## Calls made without asking

- "Contar pagos" is a switch on the recurring record, off by default, rather
  than counting every recurring entry.
- Only entries with the record's `accion` count as payments.
- The tag filter is in this part; the rest of search is part 2.
