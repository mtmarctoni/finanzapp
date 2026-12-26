# See who created and who changed an entry

## Why

Until this week only the owner wrote in FinanzApp. Now personal agents save
entries too, each with its own key, and more agents will come.

The app stores that an entry came "from an agent". It does not store which one,
and nothing shows who changed an entry later. So the owner cannot answer:

- Which agent saved this?
- What was wrong, and who made the mistake? Atlas saves 15 € at Repsol, paid with
  Revolut. The owner paid in cash. If Atlas sent "Revolut", Atlas misheard. If it
  sent no payment method, FinanzApp chose Revolut, and Atlas only has to ask.
- Which agent does it best, so that the others can copy it?

An entry saved today can never get its name later. Which key saved it is only in
the server log, and Vercel deletes that within a day.

Atlas and Nova are invented names. The real ones stay out of this repository.

## Goals

- For each entry: who created it, and each later change with who, when, and the
  old and the new values.
- For an entry from an agent: what the owner said, what the agent sent, and what
  FinanzApp put in.
- A deleted entry leaves its line.
- A new agent needs nothing. The name of its key is enough.
- Saving stays as fast as it feels today, and costs nothing.

## Non-goals

- Cripto, Caja débil and the list of Recurrentes. Agents cannot write there.
- A button that brings back a deleted entry.
- A mark in the list of Registros, and the history in the Excel export.
- Showing the history to agents.

## Anti-goals

- An entry that changed without a line, or a line that blames the wrong one.
- A line that the app can change or delete later.
- An agent or another tool that gets a different answer because of the history.
- A list with holes. Then nobody can trust it.

## Constraints

- **The repository is public.** Only invented names, shops and amounts.
- **No extra cost.** Neon's free plan holds 1 GB for each project (December
  2026). 50,000 lines take 49 MB in a test with invented data. At ten entries a
  day that is about 4 MB a year.
- **Production holds real data.** The new table is added there by hand, with a
  backup first, and only after the owner's yes for that step.

## Approaches

### What is stored

- **A. A list that only grows (picked by the owner).** One new table, one line for
  each save, change, confirmation, deletion and refused try.
- B. Two columns on each entry, "created by" and "changed by". Simple, but they do
  not say what was wrong, they hold only the last change, and they go away with
  the entry.

### Who writes the line

- **A. The app, in the same SQL statement as the entry (picked).** Both are
  stored, or neither. A test makes sure that no code goes around it. The price:
  when the line cannot be written, the entry is not saved either, and the person
  gets the usual error.
- B. A trigger in the database. It cannot be forgotten, but it does not know who
  is asking: for the database every write comes from the app. Each write would
  have to tell it anyway. What the agent sent never reaches the database, and the
  check of the migrations in `scripts/db/` does not see triggers.
- C. The app, in a second step after the save. When that step fails, the entry has
  no line, and nobody notices.

## Design

### 1. What a line holds

A new table, `entry_changes`. Nothing changes in `finance_entries`.

| Column       | Holds                                                                            |
| ------------ | -------------------------------------------------------------------------------- |
| `user_id`    | The owner of the entry                                                           |
| `entry_id`   | The entry. Empty only for a refused try                                          |
| `created_at` | When                                                                             |
| `action`     | `created`, `changed`, `confirmed`, `deleted` or `refused`                        |
| `via`        | How: `app`, `duplicate`, `recurring`, `chat`, `capture`, `api` or `agent`        |
| `actor_name` | The name of the key at that moment. Empty when it was the owner or the Asistente |
| `api_key_id` | The key. Empty as above                                                          |
| `before`     | The whole entry before. Empty for `created` and `refused`                        |
| `after`      | The whole entry after. Empty for `deleted` and `refused`                         |
| `sent`       | The text of the request, only from an agent                                      |
| `reason`     | What FinanzApp answered to a refused try                                         |

- Saving a form without a change writes no line. Only when the entry waits, that
  save confirms it, as today, and the line says so.
- Lines have no foreign keys. A line must stay when its entry is deleted.
- Lines stay forever. The app has no code that changes or deletes one.
- So a deleted entry is gone from the app, but its values stay in this table. To
  remove them for good, the line is deleted by hand in the database.

### 2. Who

- The owner, signed in to the app: "Tú".
- An agent, or another tool with a key: the name of its key in Perfil > Claves
  API. The agent cannot choose it.
- The assistant inside the app: "El Asistente".

The name is copied into the line, so it stays when the key is revoked. Two keys
with the same name count as one agent: that is what a new key for a lost one is.

### 3. What the agent sent

- The text of the request is kept as it came, up to 4,000 characters. It is kept
  also when the request was refused.
- A new optional field, `frase`: what the person said, word for word. It is only
  kept in the line. It does not change how an entry is filed, and the same request
  with another `frase` is still the same request.
- Without `frase` everything works as before. An agent sends it after it has read
  the description again. `docs/agent-api.md` gets a text for that, to copy.
- An agent that sends a wrong value (422), a text that is not JSON (400) or more
  than 100 entries a day (429) gets a line `refused`. Not more than 100 a day for
  each key, so an agent in a loop cannot fill the table. A repeated request, a
  wrong key and an error in FinanzApp get no line.
- When a refused try cannot be noted, the agent still gets its normal answer.

### 4. Registros > Capturas

The row says the name: "Desde Atlas". An entry from before this change still says
"Desde un agente".

```text
Por revisar                                             1
Bar Luna                                        -12,00 €
Ocio · Bares · Revolut                             25 dic
Comercio nuevo                                Desde Atlas
[Confirmar]  [Editar]  [Eliminar]
```

### 5. The window of a record

A new last row, "Historial". Closed, it says who created the entry and how often
it changed. Tab reaches it, and Enter or a tap opens the list below it, the oldest
line first.

```text
Etiquetas                                           viaje
Historial                         Atlas · 1 cambio      v
---------------------------------------------------------
Atlas lo guardó                             26 dic, 13:05
  «15 euros de gasolina en Repsol»
  Envió: 15,00 € · Repsol · Coche > Gasolina
  FinanzApp puso: Revolut
Tú lo cambiaste                             26 dic, 20:14
  Plataforma de pago: Revolut → Efectivo
---------------------------------------------------------
[Editar]          [Duplicar]          [Eliminar]
```

- The row has its full height from the start. The text comes a moment later, and
  the buttons do not move under the finger.
- A change is shown as the form shows it: the same labels and the same values. On
  the shared account that is the whole payment, not the stored half. So when only
  Revolut is corrected to the shared account, only that field is listed.
- A field that reads the same before and after is left out: an empty "Quién" and
  "Yo" are the same on screen. A line with no field left is not shown and does not
  count as a change.
- "Envió" lists the fields that the agent sent. "FinanzApp puso" lists shop,
  category and payment method where the stored value is not the one that was sent:
  FinanzApp chose it, or wrote the shop as the owner writes it. On the shared
  account it also says "tu mitad", with the stored amount.
- An entry from before this change has no first line. It says "Creado el 12 nov
  2026", and later changes follow below.
- When the list cannot be loaded, the row says so, and pressing it tries again.

The word "Quién" is not used here. In that window it already means who paid.

### 6. One way to write

Today ten SQL statements in six files write entries. Each goes through
`lib/entries/repo.ts` after this, and every function there that writes asks for
who and how. Leaving it out does not compile. A test looks through the code and
fails when another file inserts, updates or deletes in `finance_entries`.

Editing an entry that waits is two steps today: save, then confirm. They become
one statement and one line.

## Examples

| What happens                                          | The line            | The window says                                                     |
| ----------------------------------------------------- | ------------------- | ------------------------------------------------------------------- |
| The owner saves the quick-add window                  | `created`, app      | Tú lo creaste                                                       |
| The owner duplicates an entry                         | `created` (the new) | Tú lo duplicaste de otro registro                                   |
| Recurrentes makes the entries of the month            | one for each entry  | Tú lo creaste desde Recurrentes                                     |
| The owner asks the assistant in the app               | `created`, chat     | El Asistente lo creó                                                |
| The owner shares a bank screenshot                    | `created`, capture  | Llegó como captura (iPhone)                                         |
| Another tool saves through `/api/v1/entries`          | `created`, api      | Importador lo creó                                                  |
| An agent saves, and the entry waits                   | `created`, agent    | Atlas lo guardó, with what it sent                                  |
| The owner confirms an entry that waits                | `confirmed`         | Tú lo confirmaste                                                   |
| The owner corrects the amount of an entry that waits  | `changed`           | Tú lo cambiaste. Cantidad: 12,00 € → 21,40 €. Ya no espera revisión |
| The owner corrects 40 € to 50 € on the shared account | `changed`           | Tú lo cambiaste. Importe total: 40,00 € → 50,00 €                   |
| The owner saves a finished entry unchanged            | none                | Nothing                                                             |
| The owner deletes an entry                            | `deleted`           | Nothing yet: the entry has no window. Part 2 shows it               |
| An agent sends a category that does not exist         | `refused`           | Nothing yet. Part 2 shows it                                        |

## Later parts

Each one needs its own yes from the owner. Part 1 already stores everything that
they need.

**Part 2. Compare the agents.** A page with two things:

- For each agent, the last 30 days: saved, left as they were, corrected and in
  which field most often, deleted, refused.
- All lines, the newest first, also of deleted entries and refused tries, to
  filter by who.

**Part 3. Agents change and delete.** Step 2 of
[the agent design](2026-12-25-agent-entries-design.md), as it is written there. Its
limits for each day (50 changes, 10 deletions) are counted from this table.

## Who decided what

The owner, on 2026-12-26: see who created and who edited each record, because
agents write now and more will come; use it to correct an agent, and to copy what
a good one does; a list of changes and not two columns; first record, then
compare, then let agents change and delete.

Proposed here, and approved by the owner with this design on the same day:

- The entry and its line are stored together or not at all.
- Lines stay forever, also those of deleted entries.
- "Historial" is closed at first and shows the name.
- Changes are shown as the form shows them, so with the whole payment on the
  shared account.
- The field `frase`, and 100 refused tries a day for each key.
- Deleted entries and refused tries are stored now and shown in part 2.
- The table is added to production before the merge.

This replaces one line of the agent design: "The app itself does not show that an
agent changed an entry that the owner typed."

## Traps for the builder

- **The table comes first.** The new code cannot save an entry without it, and a
  deployment applies no migrations. `AGENTS.md` says that migrations are applied
  after the merge; this one must be there before it. The version that is live does
  not notice a new table. The previews have their own database, which needs it too.
- **`db:migrate` refuses to run in production,** because that database has no list
  of applied migrations. Use `psql` in one transaction, as for the last migration.
- **One statement.** `WITH entry AS (INSERT ... RETURNING *), line AS (INSERT INTO
  entry_changes ... FROM entry) SELECT ... FROM entry`. For a change, first read
  the row with `FOR UPDATE` in the same `WITH`. Tested on Postgres 16: two writes
  at the same moment give two right lines.
- **`sent` is text, not JSONB.** Half an emoji or a `\u0000` is valid in a request
  and an error in JSONB. It would fail the save. Read the request with `text()`
  once, and parse that. Take out NUL characters.
- **A key can be in the text by mistake.** Keys are stored only as a hash. Replace
  everything that looks like `fa_...` before `sent` is stored.
- A confirmation is a change of `origen` only. While the amount is 0 € an entry
  keeps waiting, also after an edit.
- `updated_at` is left out of `before` and `after`. It changes with every save.
- `verifyApiKey` has to return the name too. CodeQL takes everything from that
  function for a password: never hash the id or the name.
- A capture has a key too: the one of the iPhone Shortcut. It is no agent.
- `frase` must not be part of `requestHash`.
- Entries from Recurrentes can hold an empty text in Nota and Comercio, where the
  form stores nothing. Both read the same.
- `parse-entry` still inserts, although no screen calls it.
- `scripts/` and `e2e/` write with their own SQL, which is fine. `reset:test` must
  also clear the lines of the test user.
- `scripts/db/expected-schema.ts` needs an entry for the migration.
- `components/` may import only the files of `lib/` that are on the list in
  `.dependency-cruiser.js`.
- Safari skips a button without `tabIndex={0}`.
- Another branch (`feat/private-safe-cash-count`) also adds a migration and
  changes `expected-schema.ts` and `reset-test-user-data.ts`.

## Steps

One draft pull request:

1. The table, and one way to write. From here on every line is recorded.
2. The name, the text of the request, `frase` and refused tries.
3. The name in Capturas, and "Historial" in the window.
4. `docs/agent-api.md`, `docs/entry-fields.md`, `docs/screenshot-capture.md` and
   the README.

The table goes into the database of the previews when the pull request opens, so
that the owner can try it there.

Then, each after the owner's yes: the table in production, the merge, a real entry
from an agent as a check, and last the text for the agents about `frase`.

If something goes wrong, the merge is reverted. The table can stay. Once the agents
send `frase`, the field has to stay too: the version of today refuses a field that
it does not know.

## Tests

- Unit tests for the texts of every row of the examples, and for a field that
  reads the same before and after.
- The test that no other file writes entries.
- Database tests in `__tests__/integration`: each kind of line; none for an
  unchanged save, a repeated request or the entry of another user; two writes at
  once; an entry that is not saved when its line cannot be; half an emoji; 101
  refused tries; a deleted entry that can be read back from its line.
- The answers of `/api/v1/entries`, `/api/v1/captures` and `/api/v1/agent` stay
  the same. Only the list of known fields and the description also name `frase`.
- The route of the history refuses a visitor who is not signed in, and gives
  nothing for the entry of another user.
- Browser: create, edit and confirm an entry, and read all of it in "Historial",
  also with keys only. The buttons stay in place while the text loads. An agent
  saves with its key, and its name is in Capturas and in the window.

Done when the owner opens an entry that an agent saved on the phone, reads its
name and what it sent, corrects a field, and sees their own change below.

## Left to the builder

- Names, files and SQL, as long as section 6 holds.
- The exact Spanish texts, in the style of the examples.
- The columns of the indexes. Part 2 needs the newest lines, and the lines of one
  key, so that production needs no second migration.
- Commit split, following `AGENTS.md`. The change is a `feat`, and no
  `BREAKING CHANGE`.
