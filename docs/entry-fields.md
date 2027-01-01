# Entry fields

Every entry field now has one meaning. Before, the two notes held whatever the
owner typed: the merchant, a free note, a tag, a hand-typed counter or a
number. Now the merchant, the tags and a measured number each have their own
field, and the counter of a repeated payment is worked out by the app.

The design is in
[superpowers/specs/2026-12-08-entry-fields-design.md](superpowers/specs/2026-12-08-entry-fields-design.md).

## Fields

| Form label | Column(s)                   | Meaning                             |
| ---------- | --------------------------- | ----------------------------------- |
| Nota       | `detalle1`                  | Free note. Still triggers the split |
| Comercio   | `detalle2`                  | The merchant                        |
| Etiquetas  | `tags`                      | Zero or more tags                   |
| Dato       | `dato_valor`, `dato_unidad` | Optional measured number and unit   |

Qué, Categoría, Plataforma, Quién, the amount and the date are unchanged.

- **The columns keep their names.** `detalle1` and `detalle2` are still
  called that in the database, the code and the public API. Only the labels
  in the app changed, from "Detalle 1" / "Detalle 2" / "Nota 2" to "Nota" and
  "Comercio". The Shortcut, the public API and the recurring records keep
  working as before.
- **Nota still switches on the split.** The word "joyntlanda" in Nota halves
  the amount, as before. That rule did not change.
- **The app writes in Nota too.** An entry saved from a screenshot keeps the
  app's own notes there, such as "Importe original: 23,80 USD" or "mitad de
  40,00 €". Captures saved before December 2026 have them in Comercio.
- **Comercio** offers the merchants the owner already used, most used first.
  Values that are only a number are left out of the suggestions. Free text is
  allowed. It also decides how the next screenshot or ticket of that shop is
  filed; see [screenshot-capture.md](screenshot-capture.md).
- **Etiquetas** are stored trimmed, without empty or repeated values. Two
  tags that differ only in case or accents are the same tag, and the spelling
  the owner already has is kept. An entry holds at most 20 tags of up to 40
  characters. Tapping a tag opens Registros filtered to it.
- **Dato** is a number with its unit, such as "172 km" or "365,573 kWh". It
  is hidden until the owner taps "Añadir dato". The value and the unit are
  both set or both empty; the database enforces it. When the chosen Qué had a
  dato on its last entry, the field opens by itself with that unit. The form
  reads a comma or a dot as the decimal mark, so thousands are typed without
  a separator: "1750", not "1.750", which is read as 1,75. Under the field
  the form shows how it read the value, such as "= 1,75 kWh", before saving.
- **The payments of Recurrentes** have tags too, copied to each entry that they save.

The schema change is one migration,
`db/migrations/20261208_add_entry_tags_dato_and_payment_counting.sql`. It only
adds columns with defaults.

## Counted payments

A payment of Recurrentes has a "Contar pagos" switch, off by default, and an
optional "Total del plan". When the switch is on, every entry that belongs to
the payment shows its number and the total paid so far, for example
"Pago 12 · 424,80 € de 1.750,00 €". Without a plan total it shows
"Pago 39 · 19.222,47 € pagados".

- **An entry with a link counts only for its payment,** also when one of the two
  gets another name. Recurrentes stores the link when it saves or confirms an
  entry; see [recurring-payments.md](recurring-payments.md).
- **An entry without a link counts by its name:** its Qué is exactly the name of
  the payment, and its action (Gasto, Ingreso, Inversión) is the same. A refund
  filed as an Ingreso under the same Qué does not count. Neither does an entry
  that the owner refused with "No es este".
- **A counted payment has a name of its own.** The form does not let two payments
  of the same kind share it. Old ones can still do so. Then an entry without a
  link counts once, for the one with the larger total.
- **The number** is the entry's place among those entries, ordered by date.
- **The total** adds the amounts up to and including the entry. An entry
  stored as the owner's half of a shared "joyntlanda" payment counts as the
  whole payment, twice the stored amount, the same rule the duplicate check
  uses.
- **Nothing is stored.** The number and the total are computed from the
  entries each time they are shown (`lib/entries/payments.ts`). There is no
  starting point to keep in sync: every payment is in the ledger.

## Search

The design is in
[superpowers/specs/2026-12-19-search-by-tags-design.md](superpowers/specs/2026-12-19-search-by-tags-design.md).

- **The search box** on Registros and on Recurrentes looks in every text
  field and in the tags. Each word must appear somewhere in the record, in
  any order: "mercadona enero" finds a Mercadona entry with "enero" in its
  note. Case and accents do not matter: "cafe" finds "Café", "exito" finds
  "ÉXITO". Up to 8 words count; more are ignored.
- **Tag suggestions.** While a person types in the search box on Registros,
  the tags whose name holds the word being typed show under the box, from 2
  letters on: names that start with it first, at most 5, without the tags
  already picked and none once 20 are picked. Picking one (click, tap, or
  the arrow keys and Enter) adds it as a tag filter and takes the typed word
  out of the search: "repsol but" and "Etiqueta: butano" give the search
  "repsol" and the tag "butano". Enter with nothing highlighted searches as
  before. The suggestions come from the tags the page already has; there is
  no extra request.
- **The list rows** show up to 3 tags of each record, then "+N" for the
  rest, on the phone and in the desktop table. They are plain text: tapping
  the row still opens the record.
- **The "Etiquetas" chip** on Registros opens a sheet with every tag the
  owner's entries use, most used first. With two or more tags ticked, a
  switch picks **Todas** (an entry needs every tag, the default) or
  **Cualquiera** (one tag is enough). Tags match by their exact stored
  spelling.
- **The filter chips** stay on one line from 1024 px wide. When they do not
  all fit, they scroll sideways and "Limpiar" stays at the end of the row.
- **The page address** carries one `tag` parameter per tag and
  `tagMatch=any` for Cualquiera: `/records?tag=Viaje&tag=Jap%C3%B3n&tagMatch=any`.
  Without `tagMatch`, or with any other value, every tag must match. At most
  20 tags count. A link with one `tag`, such as the one a tapped tag opens,
  works as before. The Excel export follows the same parameters.
- **No schema change.** The accents are folded in the query
  (`translate(lower(...))`, `lib/search-text.ts`), and the tag filter uses the
  existing index on `tags`.

## Historial

The window of a record ends with the row "Historial". Closed, it says who
created the entry and how often it changed, such as "Atlas · 2 cambios".
Pressed, it opens the list, with the oldest line first.

- **"Tú" is the owner** in the app: the quick-add window, the form, the
  duplicate button and Recurrentes. **"El Asistente"** is the chat of the app.
  Anything else comes in with a key, and has the name that the key got in
  Perfil > Claves API, such as "iPhone" for screenshots or "Atlas" for an agent.
  The name stays when the key is revoked.
- **A change** shows each field that reads differently, with its old and its new
  value: "Plataforma de pago: Revolut → Efectivo". The fields read as in the
  form, so an entry on the shared account shows the whole payment, not the
  stored half. A save that changes nothing to read is not in the list.
- **A confirmation** in Capturas is in the list as "Tú lo confirmaste", and does
  not count as a change.
- **An entry of an agent** also shows what the agent was told, what it sent and
  what FinanzApp filled in; see [agent-api.md](agent-api.md#what-finanzapp-keeps).
- **An entry from before this list** (it came at the end of December 2026) says
  only when it was created, because nobody noted who did it. Its later changes
  are in the list.
- **Lines stay forever,** also those of a deleted entry. No screen shows those of
  a deleted entry, but its last values are still in the database.

Each line is a row of the table `entry_changes`: who, how, when, and the whole
entry before and after. It is stored in the same statement as the entry, so
there is never one without the other (`lib/entries/repo.ts`). The table is new;
`finance_entries` did not change. The design is in
[superpowers/specs/2026-12-26-who-changed-what-design.md](superpowers/specs/2026-12-26-who-changed-what-design.md).

## Public API

`POST /api/v1/entries` accepts the optional `tags`, `dato_valor` and
`dato_unidad`, and returns them. See
[public-entry-api.md](public-entry-api.md).

## Old entries were not changed

This change did not touch a single existing row. Old entries keep exactly
what was typed in them, with the new fields empty:

- Nota still holds the hand-typed notes, tags and counters, such as
  "viaje amsterdam" or "Pago 12 Thermomix 439,2/1750".
- A few entries still hold a number in Comercio, such as the kWh of a power
  bill or the total paid on the mortgage.
- No stored amount changed.

One thing this already allows: once "Contar pagos" is on for a payment of
Recurrentes, its old entries show the computed number and total next to the
hand-typed counter, so the two can be compared on real data.

## Pending: moving the old entries

Moving old entries to the new fields is a later, separate step with its own
design. It has not been done. What is already decided about it:

- It starts with a read-only report (SELECT only) that the owner runs on
  production: which shapes the two notes take, with counts and examples. The
  rules for the move are written from that report.
- The move is rehearsed on a local copy of production and checked there:
  same number of rows, same sum of `cantidad`, and every changed row listed
  with its old and new values for the owner to read.
- On production it keeps the old values of every changed row in a backup
  table, runs in one transaction, never changes `cantidad`, and can be undone
  from the backup.
- It also covers the notes of the recurring records themselves, which are
  copied into every entry they generate, and turns repeated notes into tags
  the owner picks.

It reaches production like every change to the database, after the owner's yes:
[database-changes.md](database-changes.md). That file is public, so it holds only
rules and no real note.
