# Recurring payments

Recurrentes holds what comes back: the rent, the salary, an insurance once a year.
The page Mes shows what comes in a month, what goes out and what is left. The owner
corrects an amount and presses "Guardar" once. Then every payment is in Registros,
once and on its right day.

The design is in
[superpowers/specs/2027-01-01-recurring-payments-design.md](superpowers/specs/2027-01-01-recurring-payments-design.md).
It also has the two parts that are not built yet.

## Four words

| Word     | What it is                                                                                                                                   |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| payment  | One row of Recurrentes, such as "Luz". In the table `recurring_records`                                                                      |
| entry    | One row of Registros. In the table `finance_entries`                                                                                         |
| due date | A day on which a payment comes. The app works it out each time, and does not store it                                                        |
| line     | What the owner did with one due date: it has its entry, or it was skipped with "Este mes no". In the table `recurring_due_dates`, by payment |

An entry with a line has a **link** to its payment. A due date without a line is
still open.

## When a payment comes

A payment has one or two first dates, and a rhythm: every so many weeks, or every so
many months. Each due date counts from the first date, and never from the one
before.

- **The 31st** is the last day in a shorter month. "Gimnasio" has the first date 31
  January 2027. So it comes on 28 February and then on 31 March.
- **Twice a month** is two first dates. "Nómina" comes on the 15th and on the 31st.
- **Each year** is every 12 months. "Seguro coche" comes on 14 March.
- **The first month is January 2027.** Nothing was linked before it, so every older
  month would look as if all of it was missing.
- **"Termina"** is the last day on which the payment can come. A paused payment has
  no open due dates. Its lines stay.
- "Today" is the day in Madrid, and only the server works it out.

## Which entry belongs to a due date

The owner types some payments by hand, and others come from a screenshot or an
agent. So Mes looks for each open due date in Registros before it asks for it. An
entry fits when all of this is true:

1. It has the same kind (Gasto, Ingreso or Inversión) and the same Qué. Capital
   letters and accents do not count.
2. Its day is from 10 days before to 14 days after the due date, and no other due
   date of this payment is nearer.
3. At least one sign is the same: Nota, Comercio, or the amount that the app would
   store.

When several fit, the one with the most signs is taken, and then the nearest day.
Each entry and each due date is used once.

- "Internet", 42 €, is due on 3 January. An entry "Internet" of 42 € on 4 January
  fits: one day later, and the amount is the same. The row says "Ya estaba en
  Registros, del 4 ene".
- "Cripto", 25 €, comes every Monday. An entry "Cripto" of 60 € with another Nota
  does not fit: the name alone is not enough.

"No es este" makes the app forget this entry for this payment, also after a save.
"Sí es este" takes that back.

## The amount

- **`amount` is what an entry gets.** On the shared account that is the owner's half.
  The screens show the whole payment: "Súper compartido" holds 100 € and shows 200 €
  with "tu parte 100,00 €". `lib/recurring/amount.ts` turns one into the other.
- **It follows the newest entry,** the one with the latest due date. "Luz" was 48 €.
  The owner saves 51,37 € in January, so February proposes 51,37 €. A later
  correction in Registros does the same. An entry of 0 € changes nothing, because it
  waits for its euros.
- **A plan ends when it is paid.** "Robot de cocina" costs 1.200 € in parts of 100 €.
  The last part takes what is left, and that rest does not become the new amount.
  "Este mes no" moves the end by one due date. Which entries count is in
  [entry-fields.md](entry-fields.md#counted-payments).

## What Guardar does

The page sends the ticked rows, each with the amount that the app proposed and the
one that stands in the field. It also sends the entries that were there already.

1. The server takes the lock that screenshots and agents take too, and works the
   month out again.
2. When something is not what the owner saw, it saves nothing. The page then says
   "La lista ha cambiado. Revísala y guarda otra vez." This also stops a second
   press, and a second tab.
3. Otherwise it stores the entries, their lines and the new amounts. All of them, or
   none.

"Deshacer" deletes the entries of this save, and takes its links away. A new amount
stays. When an entry is deleted later in Registros, its due date is open again. But
when the payment comes on another day since then, or is paused, that old date has no
row any more.

A screenshot that comes after the save waits in Capturas as "Posible duplicado"; see
[screenshot-capture.md](screenshot-capture.md).

## Where the code is

| File                                          | What it does                                                          |
| --------------------------------------------- | --------------------------------------------------------------------- |
| `lib/recurring/rhythm.ts`, `words.ts`         | The due dates of a payment, and how they read                         |
| `lib/recurring/match.ts`                      | Which entry belongs to which due date                                 |
| `lib/recurring/plan.ts`, `amount.ts`          | The end of a plan, and the half of a shared payment                   |
| `lib/recurring/month.ts`, `load-month.ts`     | The rows of a month, and what they read from the database             |
| `lib/recurring/sums.ts`                       | The five sums. The browser uses it too, while an amount is typed      |
| `lib/recurring/save-month.ts`, `follow.ts`    | Guardar, Deshacer, the actions of a row, and the amount that follows  |
| `lib/recurring/repo.ts`, `request.ts`         | Reads and stores payments, and checks what a request holds            |
| `app/api/recurring/`, `components/recurring/` | The addresses, and the screens: Mes in `month-view.tsx`, and the form |

`recurring_due_dates` has no user of its own. Every query on it goes through the
payment or the entry of the user who is signed in.
