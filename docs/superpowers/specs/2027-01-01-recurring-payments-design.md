# Recurrentes: what is sure each month and each year

Three words in this document:

- A **payment** is a row of Recurrentes. An income and an investment are payments
  too.
- An **entry** is a row of Registros.
- A **due date** is a day on which a payment comes.

## Why

The owner wants "knowledge about all aspects of my finances". For Recurrentes that
means three things: what comes and goes each month for sure, what is left of it,
and the same for payments that do not come every month, such as a yearly
subscription.

The page cannot say that today. Two facts are missing, and they cause almost
everything else:

- A payment knows its day ("14"), but not its month, its weekday or its start.
- An entry does not know which payment it belongs to. The app compares names.

Tried on 1 January 2027, with invented payments:

| What a person does                                                | What happens today                                                                 |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Has a car insurance of 420 €, due on 14 March, and saves January  | 420 € are saved in January, and again in every other month                         |
| Presses "Generar registros" twice, with three payments of 100 €   | 500 € are saved. The message is the same both times                                |
| Pays 200 € from the shared account                                | 200 € are saved. Typed by hand, the same payment is saved as 100 €                 |
| Pays the gym on the last day of the month                         | The payment of February is saved on 3 March. In a year, 4 of 12 get lost           |
| Types the internet bill of 42 €, and presses the button later     | It is saved twice: 84 €                                                            |
| Sends the bank screenshot of a bill that the button already saved | It is saved again. One day later there is no "Posible duplicado"                   |
| Looks when the car insurance comes                                | "próximo 14 ene"                                                                   |
| Has paid all 12 parts of a plan of 1.200 €                        | The button saves part 13                                                           |
| Changes the name "Gimnasio" to "Gimnasio Centro"                  | The old entries lose their number, and the next one is "Pago 1"                    |
| Asks what is left of January                                      | Inicio says 474 €, Análisis says −351 €. Only one of them subtracts the investment |

With an invented list of 25 payments, one press for each month of 2027 saves about
63.800 € of expenses. Right would be about 21.600 €.

## Goals

- See for each month, from the payments alone: income − expenses = **Ahorro**, and
  Ahorro − investment = **Libre**.
- See the same for the next 12 months. A yearly payment counts once, in its month.
- Save the payments of a month from a list that can be corrected first.
- What is saved is right, and it is saved once.
- See what is missing.
- Put a payment on the list from an entry in Registros, in a few presses.
- "Ahorro" and "Libre" mean the same on every page.

## Non-goals

- Everything the owner owns ("equity"). The app does not know bank accounts,
  property or debts, and Caja débil hides its amounts on purpose. This can become
  a page of its own later.
- Saving without the owner, and reminders.
- A search for recurring payments in old entries.
- The assistant does not learn about Recurrentes.
- Old entries are not corrected.

## Anti-goals

- An entry that the owner did not see before it was saved.
- A sum that looks exact while a payment is silently left out of it.
- More work at the start of the month than one press, as today.

## Constraints

- **The repository is public.** Only invented payments and amounts.
- **Production holds real data.** The change goes the way of
  [database-changes.md](../../database-changes.md): two pull requests, and the
  owner presses the button.
- No new dependency and no extra cost.

## Approaches

### How far to go

- A. Repair only the button. Quick, but the page still cannot say what a year
  costs.
- **B. Redesign in three parts (picked by the owner).** First the dates, the link
  and the list. Then the overview. Then extras.
- C. Recurrentes becomes only a plan, and never makes entries. But the button is
  used every month, and without it every payment is typed by hand.

### How the app knows when a payment comes

- A. Today's word ("Mensual") plus a start date. Twice a month takes two payments,
  and every 3 months or every 2 years is not possible.
- B. Every N weeks or months from one first date. Twice a month still takes two.
- C. The text of a calendar rule. It can say everything, but it needs a library
  and nobody can read it in the database.
- **D. B with one or two first dates (picked).**

### How an entry knows its payment

- **A. A small table between them (picked).** One line for each due date, with its
  entry. Two entries for one date are impossible, and "not this month" has a
  place.
- B. A column on each entry. Then "not this month" has no place, and every query
  on entries meets a column that only this page needs.
- C. The name, as today. A new name cuts a payment from its entries.

### How the entries are made

- **A. The owner sees the list and presses once (picked).**
- B. The app saves each payment on its day. That needs a job every night, and a
  price that went up is saved wrong without anyone looking.

## Part 1: dates, link and list

### 1. When a payment comes

New columns in `recurring_records`:

| Column            | Holds                                                     |
| ----------------- | --------------------------------------------------------- |
| `every_n`, `unit` | Every 1 `month`, every 2 `week`. A year is 12 months      |
| `first_dates`     | One date, or two for "twice a month". It counts from here |
| `starts_on`       | No due date before this day. Set when a pause ends        |
| `ends_on`         | No due date after this day. Empty: no end                 |
| `refused_entries` | The entries that "No es este" refused (section 5)         |

- Each due date is counted from the first date, not from the one before. A month
  that is too short takes its last day. So 31 January gives 28 February and then
  31 March.
- "The last day of the month" is a payment on a 31st.
- A paused payment has no due dates.
- A due date is **open** until it is saved or marked "este mes no".
- **One function gives the due dates of a payment between two days.** Every screen
  uses it: Mes, 12 meses, Todos and the form.

A tax in June and in November is two yearly payments. Dates that are not evenly
spread are rare, and a list of dates makes the form harder for all others.

### 2. The form

"Se repite" replaces "Frecuencia" and "Día del mes":

```text
Se repite                      Termina (opcional)
[ Cada año            v ]      [ dd/mm/aaaa ]
Próximo pago
[ 14/03/2027 ]
Vendrá el 14 mar 2027, el 14 mar 2028, el 14 mar 2029…
```

- The choices are "Cada mes", "2 veces al mes", "Cada año" and "Otro…". "Otro…"
  asks for a number and "semanas" or "meses". "2 veces al mes" asks for a second
  date, "Y el otro".
- In a new payment "Próximo pago" is empty and must be filled in. A day that the
  app guessed would be saved by mistake.
- Later it shows the first due date that is still open, also when its day is over.
  Saving without touching it changes nothing. So a payment on the 31st shows 28
  February and stays on the 31st. When the payment has ended, it is empty.
- **When the owner changes the date or the rhythm,** the payment counts again from
  the date in the field. Nothing before it is asked for, and what is saved stays.
  The form says "Guardado hasta el 20 ene" and takes only a later date.
- Example: on 1 January the owner saves the whole month, with Internet on the
  20th. On the 5th the bank moves it to the 22nd. The field shows 20 February, the
  owner types 22 February, and January stays as it is.
- **When a paused payment goes on,** it keeps its dates, and `starts_on` becomes
  today. So the months of the pause are not asked for.
- Under 28 February, and under any other last day of a short month, stands a hint:
  for the last day of every month, choose a day 31.
- "Importe" is the whole payment, also on the shared account. Then the form also
  says "Tu parte: 100,00 €", as the form of an entry does.

The list and the side panel say it in words: "Cada mes, día 14", "2 veces al mes,
días 2 y 16", "Cada año, 14 mar", "Cada 3 meses, día 20", "Cada 2 semanas, los
viernes", and "acaba el 7 feb 2027".

### 3. The link

A new table, `recurring_due_dates`, with one line for each due date that is done:

| Column       | Holds                                             |
| ------------ | ------------------------------------------------- |
| `record_id`  | The payment. When it is deleted, its lines go too |
| `due_date`   | The day on which it was due                       |
| `entry_id`   | The entry. Empty means "este mes no"              |
| `found`      | True when the entry was there before "Guardar"    |
| `created_at` | When                                              |

- `record_id` and `due_date` together are the key. So the database refuses a
  second entry for the same date. An entry belongs to one payment at most.
- When an entry is deleted, its line goes. The payment is open again.
- When a payment is deleted, its entries stay in Registros. But it also disappears
  from the months before. The question before the delete says so, and names the
  other way: pause it or give it an end.
- `finance_entries` does not change.

### 4. The page

The page gets tabs with their own addresses. **Mes** is `/recurring`, and the
month is in the address (`?mes=2027-02`). **Todos** is `/recurring/all`. Part 2
puts **12 meses**, `/recurring/year`, between them. "Nuevo" stays at the top of
each tab.

```text
[Mes]  [12 meses]  [Todos]                                   [+ Nuevo]

‹  Enero 2027  ›                             Solo tus pagos recurrentes
Ingresos     − Gastos     = Ahorro     − Inversión     = Libre
2.200 €      2.185 €      15 €         400 €           −385 €
----------------------------------------------------------------------
[x] Por guardar                                               19 pagos
[x]  2 ene   Fondo indexado                               [ 300,00 € ]
             Falta · Banco
[x] 10 ene   Súper compartido                             [ 200,00 € ]
             Joyntlanda · tu parte 100,00 €
[x] 15 ene   Nómina                                     [ +1.100,00 € ]
             Banco
[ ] 20 ene   Agua                                         [  36,00 € ]
             Se queda pendiente · Este mes no
Entran 2.200,00 € y salen 1.656,88 €                [Guardar 18 pagos]
----------------------------------------------------------------------
Guardados                                                      2 pagos
 ✓   1 ene   Alquiler                                        −850,00 €
             Ya estaba en Registros, del 1 ene · No es este
```

**Mes is the list that the owner sees before saving.** There is no extra window
and no question of the browser. "Generar movimientos" goes away.

- **Rows.** All due dates of the month, and all lines of the month in the new
  table, also of a payment that is paused or changed since. By day, then by name.
  "Today" is the day in Madrid.
- **Sums.** An entry counts with its own kind and amount. An open row counts with
  what stands in its field, ticked or not. "Este mes no" counts nothing. A shared
  payment counts with the owner's half. The sums follow while an amount is typed.
- **Por guardar.** All rows are ticked at first, also due dates that are still to
  come: the owner saves the whole month in one press. "Falta" in red means that
  the date is over.
- **The amount** is the whole payment and can be corrected.
- **A row without a tick** stays open. It offers "Este mes no", which takes the
  payment out of this month at once. "Sí viene" brings it back.
- **Guardar** saves the ticked rows. When an amount cannot be read or is 0, the
  cursor goes to that field and nothing is saved.
- **After it,** a message says how many were saved, and names every new amount:
  "18 pagos guardados en enero. Importe nuevo para la próxima vez: Luz 51,37 €".
  "Deshacer" stays for 8 seconds, as in Registros. It deletes the entries that
  this save made and takes all its links away. A new amount stays.
- **When nothing is open,** the page says "Todo guardado en enero".
- **A month that has not begun** shows what will come and what is already in
  Registros, without ticks and without the button: "Lo que vendrá en febrero.
  Podrás guardarlo desde el 1 de febrero."
- **The first month is January 2027.** Before it there are no lines, and every old
  month would look as if all of it was missing.
- **The month before.** When due dates are still open there, a line at the top
  says so and opens it: "En enero faltan 2 pagos".
- **A payment without a date** (section 11) is named in a line at the top, with
  the way to its form. The line says that it is in no sum until then.
- **Without any payment** the page says how to start: "Nuevo", or "Se repite" in
  an entry.

In an open row the name opens the form of the payment. In a saved row it opens the
edit page of the entry. Afterwards the owner is back in the same month.

**Todos** is the list of today, with its search, its filters and its side panel.
It shows the rhythm in words and the same next date as the form. Only Mes looks
into Registros, so Todos does not say "Falta". "Por día" becomes "Por fecha" and
sorts by the next date. Its three cards stay until part 2. They use the due dates
of the next 12 months, and count a shared payment with the half.

### 5. Entries that are already there

The owner types some payments by hand, and others come from a screenshot or an
agent. So the app looks for each open due date in Registros. An entry fits when:

- it has the same kind (Gasto, Ingreso or Inversión) and the same Qué. Capital
  letters and accents do not count;
- its day is from 10 days before to 14 days after the due date, and no other due
  date of this payment is nearer. For this rule a payment has no start and no end.
  So one that starts on Friday 15 January does not take the entry of Friday 8
  January. After a change of the date or the rhythm, the saved due dates stand for
  the time before;
- at least one of these is the same: Nota, Comercio, or the amount that the app
  would store. An empty Nota or Comercio says nothing.

When several fit, the one with the most signs is taken, and then the nearest day.
Each entry and each due date is used once. All payments take part, also with their
due dates of the month before and after. Otherwise the entry of one payment on 1
February is taken for another payment of 25 January with the same name. Entries
that wait in Capturas count too.

Tried on half a year of real entries, this rule found 140 of 142 due dates, and no
wrong one. For the other two there was no entry. The part about the nearest date
came later. It changes nothing for a payment that comes once a month or less
often. The name alone is not enough, because some names have many entries for
different things.

- The row stands under "Guardados": "Ya estaba en Registros, del 4 ene".
- **"No es este"** puts the payment back to "Por guardar" at once. The app
  remembers it, and never takes this entry for this payment again. "Sí es este"
  brings it back. "No es este" stays on the row after "Guardar" too. Then it also
  takes the link away.
- Opening the page stores nothing. "Guardar" also stores these links.
- When no row is ticked, the button says "Confirmar 2 pagos" and stores only the
  links. That happens in the first month: the old button saved it, and the owner
  confirms it with one press.

### 6. The amount

- **`amount` keeps what it holds today: what an entry gets.** For a payment on the
  shared account that is the owner's half. The form and the list show and take the
  whole payment, as the form of an entry does. So no stored amount changes, and
  the entries of the old button fit.
- Example: "Súper compartido" holds 100,00 €. The form shows 200,00 € and "Tu
  parte: 100,00 €". A payment that holds the whole by mistake shows twice as much.
  The owner corrects it once.
- **The amount follows the newest entry.** When an entry gets its link and has
  another amount than the app proposed, the payment takes that amount for the next
  time. The same happens when the entry is corrected later in Registros. So a
  price that went up is typed once. Example: Luz was 48,00 €. The owner types
  51,37 in January, and February proposes 51,37.
- The newest entry is the one with the latest due date. So an older month that is
  saved late changes nothing. An amount of 0 € changes nothing either: that is an
  entry of an agent that waits.
- **"Contar pagos" follows the link.** An entry with a link counts only for its
  payment, also when one of the two gets another name. An entry without a link
  counts by its name, as today, but not when "No es este" refused it.
- The entries from before 2027 have no link. So the form warns when the owner
  gives a counted payment another name. And a payment that counts needs a name of
  its own: the form does not let two payments of the same kind share it.
- **A plan with a total ends when it is paid.** The app first looks for entries
  (section 5) and counts after that. What is left is the total minus all that
  "Contar pagos" counts. The due dates without an entry take their amount in
  order, and the last one takes the rest. Then no more due dates come. The row
  says "Pago 11 · quedarán 100,00 €". The rest does not become the new amount.
  "Este mes no" moves the end by one due date.
- A due date with an entry always stays in the list. So the last part is there too
  when it came by screenshot.

### 7. What Guardar does

- Everything happens in one transaction, under the lock that screenshots and
  agents use. A screenshot that arrives in the same second then sees the new
  entries.
- The request says what the owner saw: the ticked rows with their amounts, and the
  entries that were already there.
- The server works the month out again. When something is different, it saves
  nothing. For example, an agent saved the same payment a minute ago. The page
  then loads the list again and says "La lista ha cambiado. Revísala y guarda otra
  vez." Ticks and typed amounts stay.
- Then it stores the entries, the links and the new amounts. All of them, or none.
- An entry looks as today: the due date as its day, the name as its Qué, and the
  same category, platform, Quién, Nota, Comercio and tags. A payment without a
  platform gives an entry without one. Today it gets the text "any".

### 8. "Se repite" in the window of an entry

Many payments are in Registros and not in Recurrentes. So the window of an entry
gets a fourth button, "Se repite", beside Editar, Duplicar and Eliminar.

1. The owner opens "Seguro coche", 420 €, of 14 March 2026, and presses "Se
   repite".
2. The form of a payment opens in place of the window, filled in from the entry.
   On the shared account it has the whole amount.
3. The owner picks "Cada año". "Próximo pago" becomes 14 March 2027.
4. After "Guardar" the owner is back on the same row in Registros.

- The day of the entry is the first date, and the entry is linked to it. Payment
  and link are stored together or not at all.
- When the entry is older than one period, the due dates in between are asked for
  like all others, from January 2027 on. Most of them are found by section 5.
- When a payment with the same name and kind is there already, the form says so,
  with a link to it. The owner can still save.
- An entry that belongs to a payment shows a line instead of the button: "Pago
  recurrente: Cada año, 14 mar". It opens the payment.

### 9. A screenshot or an agent after the list

The owner saves the list on day 1. On day 4 comes the bank screenshot of the same
bill.

- Today the search for doubles looks one day around a screenshot, and only on the
  same day for an agent. For these two, an entry with a link also fits when the
  day is right for its due date, by the rule of section 5. The amount must still
  be the same. Then the second entry waits in Capturas with "Posible duplicado".
- Example: Internet is saved for 20 January, and then its date moves to the 22nd,
  from February on. The screenshot of 22 January still belongs to the saved 20
  January.
- A photo in "Nuevo registro" uses the same search and keeps its one day. There a
  match is the end: "Ya tienes esta entrada". It must not stop a real second
  purchase.
- One error goes away: an entry at midnight of the day before is not found today,
  because the search starts at noon. It must compare days and not hours.

### 10. The keyboard

| Key        | In Mes                                                                                  |
| ---------- | --------------------------------------------------------------------------------------- |
| `↓` `↑`    | Moves through the rows of both groups. In an amount: to the amount of the next open row |
| `↵` or `E` | Opens the payment in an open row, the entry in a saved row                              |
| `Espacio`  | Ticks or unticks the marked row                                                         |
| `Tab`      | Goes from the row to its amount                                                         |
| `⇧←` `⇧→`  | The month before, the month after                                                       |
| `⌘↵`       | Guardar or Confirmar                                                                    |
| `⌘Z`       | Deshacer, while its message is on screen                                                |

`⌫` does nothing in Mes. Todos keeps its keys. The window "Atajos de teclado"
names the new ones.

### 11. The database change

Two pull requests, because the live version needs `frequency` and `dia`:

1. **The first one** adds the columns, the table and a trigger. The trigger keeps
   both ways the same: what the live version saves reaches the new columns, and
   the new version fills `frequency` and `dia` with the nearest word.
2. **The second one** removes `frequency`, `dia` and the trigger, when part 1 is
   live. Its file stops while a payment has no date.

- A monthly payment gets its date by itself: its day in January 2027.
- A yearly or a weekly payment gets none, because nobody stored the month or the
  weekday. The page asks for it once.

## Part 2: the year, and the same words everywhere

### 12. 12 meses

This month and the next 11. Each month has the same sums as in Mes, with the
amounts of today for what is still to come.

- The five sums for a month on average, and below each one the sum of the year.
- 12 bars of Libre, in red under zero. A bar opens its month. A line says how many
  months end under zero.
- "Pagos que no vienen cada mes": each payment with two months or more between its
  due dates. Name, amount, rhythm, next date, per month on average, and per year,
  the largest first. At the end stands what goes out in total.

Todos shows for each payment what it costs in these 12 months. Its three cards go
away.

### 13. Ahorro and Libre

| Where                       | Today                           | Then                                                                                                                    |
| --------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Inicio, at the top          | "Balance de enero"              | "Ahorro de enero", the same number. With an investment in that month, a line says "Libre: 120,00 € después de invertir" |
| Análisis, tile              | "Neto"                          | "Libre", the same number                                                                                                |
| Análisis, savings rate      | "Ahorrando"                     | "Ahorro 8.448,54 €"                                                                                                     |
| Análisis, chart of the time | "Acumulado", "Neto del periodo" | "Libre acumulado", "Libre del periodo"                                                                                  |
| The assistant               | `netBalance`                    | `ahorro` and `libre`                                                                                                    |

"Neto" stays on the page of one category. One category has no savings.

## Part 3: extras

Only an outline. It needs a short design of its own and the owner's yes.

- **A price that changed:** "Internet: 42 € → 45 € desde marzo". The linked
  entries know it.
- **Fixed and free spending of a month:** an entry with a link is fixed. All
  others were decided in that month.

## Who decided what

The owner, on 2027-01-01: way B, and the words Ahorro and Libre on all pages.
Equity only if it is easy. It is not, so it is a non-goal here.

Proposed here, for the owner to check:

- The list is the page. All rows are ticked, and one press saves the month.
- "Se repite" is in part 1. The owner heard the idea and liked it.
- A corrected amount is the amount for the next time.
- "Importe" is the whole payment, also on the shared account.
- A month before January 2027 cannot be opened. One that has not begun can be
  looked at, but not saved.
- The rule of section 5: same Qué, and from 10 days before to 14 days after.
- Payments with uneven dates are several yearly payments.
- A payment with "Contar pagos" needs a name of its own.
- Three tabs, and the three cards go away in part 2.

## Traps for the builder

- **Read dates as text** (`first_dates::text[]`, `due_date::text`). On a computer
  in Madrid the driver gives a date as 23:00 of the day before.
- **An amount from the database is a text.** `storedAmount` in
  `lib/entries/repo.ts` then skips the rounding, and 33,333 € is saved with three
  decimals. Turn it into a number first.
- **`lib/recurringActions.ts` has `'use server'`,** checks no session and takes
  the user id from the caller. It is safe only because no page imports it. Move
  the code to plain modules in `lib/recurring/`. Each route checks the session and
  takes the user id only from it.
- **`recurring_due_dates` has no user.** Every query on it goes through
  `recurring_records` or `finance_entries` to the user.
- **Only `lib/entries/repo.ts` writes entries.** `insertEntryRows` runs inside the
  transaction of `withCaptureLock`. `updateEntryById` has no transaction yet, and
  section 6 needs one there.
- "Contar pagos" is one query in `lib/entries/payments.ts`. It takes payments with
  the same name and kind together and uses the larger total. With the link each
  payment counts alone. Old payments can still share a name, and even then no
  entry may count twice. The rule for the shared half is a copy of
  `shouldSplitTransaction`.
- `Deshacer` in Registros waits before it deletes, so a link survives it. In Mes
  the entries are deleted at once.
- A copy made with "Duplicar" has no link.
- The live version also runs its tests on the new structure (CI). An insert
  without the new columns must still work, and so must a step back to that
  version.
- A test describes the move from 31 February to 3 March as intended:
  `__tests__/lib/recurring-actions.test.ts`.
- `e2e/recurring.spec.ts` saves into the years 2001 to 2003, to stay out of the
  way of other tests. These months cannot be opened any more. Use January 2027,
  and untick all rows but the test's own.
- **Rows with the arrow keys must not stand in a `<form>`:** letters do nothing
  there. `moveRow` marks the first button or link of a row, never a tick box. A
  page that scrolls on `Espacio` must not do so on a row.
- The name alone does not name a field: "Cripto" can come four times in a month.
  Labels for screen readers need the day too.
- `components/` may import only the files of `lib/` on the list in
  `.dependency-cruiser.js`.
- In Análisis the chart has a second formula for old answers of the API. It
  forgets the investment.
- New rows for `scripts/db/every-table.ts`, `scripts/seed-db.ts` and
  `scripts/reset-test-user-data.ts`.

## Steps

1. **Part 1, one pull request and one release.** A `feat(recurring)` with a
   `BREAKING CHANGE`: the button goes away, and a shared payment now shows its
   whole amount. In this order: the function for the due dates; the database
   change; the form and Todos; Mes with saving, found entries and Deshacer; "Se
   repite"; the doubles of section 9; the documents.
2. **After it is live,** the owner presses "Confirmar" for January and gives a
   date to the payments that have none. Then the owner looks at the amounts of
   shared payments and fills the list with "Se repite".
3. **The columns go away,** a small pull request.
4. **Part 2, one pull request and one release.**

Documents: a new `docs/recurring-payments.md` with the rules of sections 1, 5 and
6, and its line in `AGENTS.md`. Also `docs/entry-fields.md`,
`docs/screenshot-capture.md`, `docs/agent-api.md` and `config/whats-new.ts`.

## Tests

- **Due dates:** 31 January, 28 February, 31 March; 29 February every year; every
  2 weeks over the end of a year; two first dates; the first and the last day
  count; a paused payment, and one that goes on; another date after the month is
  saved; a plan that ends with a rest.
- **The year 2027** for an invented list, counted by hand: income, expenses and
  investment of each month.
- **Found entries:** each sign alone; an empty Nota is no sign; the better of two;
  each entry once; a weekly payment over the end of a month, and one that starts
  today; "No es este" on the next visit, and when the link is stored; a screenshot
  in the month in which the date changed.
- **Database:** a saved month gives its entries, links and lines in Historial; a
  second press saves nothing; an entry that cannot be saved stops all of it; a
  deleted entry opens its payment; a deleted payment leaves its entries; the
  amount follows the newest one only; a shared payment and the entry of the old
  button agree; the count goes on after a new name; a plan whose last part came by
  screenshot; a refused entry does not count; the payment or the entry of another
  user is refused.
- **Routes** refuse a visitor who is not signed in.
- **Browser:** save a month with keys only; correct an amount and see it next
  month; "Ya estaba en Registros" and "No es este"; Deshacer; "Se repite" from
  Registros; the page at the width of a phone.

Done when the owner opens Recurrentes at the start of a month, sees what comes and
what is left, corrects one amount, presses once, and finds the same numbers in
Inicio. And when the page says in one line what the year costs for sure.

## Left to the builder

- Names of files and functions, the routes and the SQL.
- The exact Spanish texts, in the style of the examples.
- The look of the tabs, the rows and the bars, with what the app already has. On a
  phone the five sums stand below each other.
- Limits for what is typed, such as every 1 to 60 weeks or months. The server
  checks all of it again.
- The split into commits, following `AGENTS.md`.
