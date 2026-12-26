# Private amounts and a count by bill (Caja débil)

## Why

The page Caja fuerte keeps track of cash in a box: what goes in, what goes out
and what should be there. Seen in the app on 2026-12-26, with sample data:

| What a person does                             | What happens today                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------------ |
| Opens the page                                 | Every amount is on screen at once, also for the person next to them                  |
| Takes out two bills of 50 €                    | They type the amount. The bills fit only in the note, so the app cannot count them   |
| Counts the cash, and it matches                | Nothing is saved. A month later nobody can say when the last good count was          |
| Counts 50 € less than expected, and saves that | 780 € becomes 730 €, which is right                                                  |
| Remembers later that they took out those 50 €  | They add the withdrawal, and 730 € becomes 680 €. The same 50 € were taken off twice |

## Goals

- Nobody who looks at the screen sees an amount before the person asks for it.
- The app knows how many bills of 500, 200, 100 and 50 € should be there.
- Every count is kept. It says whether the cash matched and, if not, which
  bills were missing or left over.
- A movement that is remembered later explains an old difference. It never
  changes what was counted.
- All of it works with the keyboard only, and with one thumb on a phone.

## Non-goals

- No PIN and no Face ID for the page. The app already has its sign-in.
- No bills under 50 € and no coins. Old amounts with cents stay readable.
- No change to old rows: their notes are not turned into bills.
- No editing of a saved row. Delete it and add it again, as today. The browser
  question before a delete stays.
- No reminder by mail or push, no photo, no export.

## Approaches

- **A. A count is a new start (picked).** The cash now is the last count, plus
  what went in after it, minus what went out. The difference of a count is
  worked out at every reading and never stored. A movement that is added before
  a count changes only the difference of that count.
- B. Add up everything and store the difference as one more movement (today).
  A movement that is added later is taken off twice, unless the person also
  finds and corrects the old difference.
- C. Lock everything before a count, as bookkeeping does. Then a remembered
  movement can never get its real date, and that is the most useful thing this
  page can do.

## Design

The owner approved on 2026-12-26: hidden amounts, picking bills, a count as the
new start, adding a movement later, no PIN, one fresh count to begin with, and
the name "Caja débil". Everything else below was decided while writing this.

### 1. What is stored

The table `safebox_movements` gets four whole numbers: `bills_500`,
`bills_200`, `bills_100` and `bills_50`. All four are filled or all four are
empty. When they are filled, `amount` is their sum.

There is one new kind of row, `count`: the bills that were there at that
moment. A count of an empty box is 0 €.

From now on the app writes only `deposit`, `withdrawal` and `count`. The kinds
`opening` and `adjustment` stay readable. Rows from before have no bills.

The migration adds columns and widens two checks. The version that is live
accepts that, and the new version does not work without it. So it runs in
production **before** the merge, not after it as usual.

### 2. What should be there

One pure function goes through all rows, oldest first, and keeps the cash: the
amount and the bills.

- A deposit adds and a withdrawal takes off. An old row does so by its amount.
- A count replaces the cash. Its difference is what was counted minus what the
  function had until then, bill by bill.
- Until the first count with bills, the app knows only the amount.

| Row                          | Cash after it | Difference       |
| ---------------------------- | ------------- | ---------------- |
| 3 Dec, count                 | 700 €         |                  |
| 10 Dec, deposit, 1 × 200 €   | 900 €         |                  |
| 18 Dec, withdrawal, 2 × 50 € | 800 €         |                  |
| 26 Dec, count                | 750 €         | 1 × 50 € missing |

A withdrawal of 1 × 50 € on 20 Dec, added later, leaves the cash at 750 €. The
count of 26 Dec then matches.

The first count has no bills to compare with, so it is a **start**. Before it
is saved, the person sees how it differs from the old total. Afterwards it
never says "No cuadra".

**The one thing the app refuses** is a change that leaves the cash now with
less than zero bills of a value, or less than 0 €. The message tells the person
to count first. That always helps: a count always works, and older rows no
longer change the cash after it. A row before the last count is never refused.

### 3. The order of a movement and a count

The order decides the result now, so the app never guesses it in silence.

- A count is always now, by the clock of the server. So is a movement with
  today's date.
- A movement on another day is stored at noon of that day, in the time zone of
  the device.
- When that day has a count, the form asks if the movement came before or after
  it. With two counts there is a third answer, between them. "After" is
  selected, unless a count of that day did not match. Then nothing is selected
  and the person must answer: both answers are likely, and the wrong one would
  make the cash wrong without a sign. The same goes for a first count that
  differs from the old total.
- An answer is about the counts that were there. When another device adds one
  more, the form asks again.
- "Before" is stored one millisecond before the count, and "after" on another
  day one millisecond after it. No extra column.
- When a movement goes before a count, the form says so: "Va antes del recuento
  del 26 dic, así que no cambia lo que hay ahora."
- A date in the future is refused, by the form and by the server.

### 4. Hiding

- Every visit starts hidden. The browser stores nothing about it.
- **Mostrar** next to the title shows the amounts, and then says **Ocultar**.
  The key `M` presses it.
- Hidden are: the total, the bills, the amount and the bills of each row, what
  was left after it, what was missing in a count, and every note. Old notes
  hold amounts as text.
- Not hidden are: the kind and the day of a row, if a count matched, and how
  long ago the last count was.
- Hidden means not in the page. Dots, always the same number, take the place of
  the total, of each tile and of the amount of a row. Screen readers hear
  "Importe oculto". A blur would show the length. Everything else that is
  hidden is left out.
- The amounts hide again after 60 seconds without the pointer, a key or
  scrolling, when the tab or the app goes to the background, and when the
  person leaves the page. The clock decides, not a timer alone: a timer stands
  still while the computer sleeps.
- **Contar** hides them too, so that the person counts without seeing what is
  expected. Ingresar and Retirar leave them as they are.

This is against eyes, not against someone who uses the unlocked device. An
iPhone can also take its picture for the app switcher before the page hides.

### 5. The page

From top to bottom:

1. The title, with Mostrar next to it.
2. A card: "Debería haber", the amount, the status, and Ingresar, Retirar and
   Contar.
3. Four tiles: how many bills of 500, 200, 100 and 50 €. They take the place of
   Entradas, Salidas and Ajustes.
4. The history, newest first.

The status is one line: "Contada hace 23 días. Cuadraba." After 30 days it adds
"Toca contar." After a start it says only when: "Contada hoy."

Until the first count with bills, a card takes the place of the tiles. It asks
the person to take out the bills under 50 € and to count once. Movements work
before that too. With no rows at all, the page shows only that request.

The page loads again when a window opens and when the person comes back to it:
another device may have saved something. If that load fails, the old rows stay.

A row shows its kind, its bills and its day, and its note below them. On the
right it shows its amount and what was left after it. A count shows "Cuadra" or
"No cuadra" and what was counted, and below it what was missing or left over.

### 6. The forms

**The bills field** is one line per value: minus, a number, plus. The number is
a field, so 12 can be typed. The arrows up and down change it by one. Minus and
plus are for fingers: Tab skips them. Below them is the total. The most is 999
bills of a value.

**Ingresar and Retirar** ask for the bills, the day (today is filled in), the
answer of section 3 when it is needed, and a note if wanted.

**Contar** never shows the expected amount first. Comparar loads the page's
data again, because another device may have changed it, and compares:

- It matches: the count is saved at once, and the window says so.
- It does not match: the window names the bills, says what happened since the
  last count, and asks if something was not written down: "Falta 1 billete de
  50 €. El 3 dic cuadraba. Desde entonces hay 1 ingreso y 1 retirada."
  **Volver a contar** keeps the numbers. **Guardar recuento** saves them.
- There is nothing to compare with yet: the count is saved at once.

**One window saves one row.** It makes the id of that row. When the connection
breaks before the answer comes, the person presses again. The same id then
changes the row that is already there.

Someone who changed one bill for two smaller ones adds a withdrawal and a
deposit. If they forget, the count shows it: "Falta 1 billete de 100 € y sobran
2 de 50 €".

### 7. Name, address and key

- The name is "Caja débil" in the menu, the list of keys, the title and the
  browser tab. Sentences say "la caja". The icon is a closed parcel.
- The page moves from `/safebox` to `/cash`. The old address leads there. The
  table, the API addresses and the code keep the word `safebox`.
- `G`, then `F` stays, because hands know it.

### 8. Release

This is a breaking change, so a major version: the total is worked out in
another way, amounts are no longer typed, and `/api/safebox` answers in another
shape.

**There is no way back to the version before.** It adds a count to the sum and
cannot draw its row. After the first new count, a problem is fixed forward.

## Traps for the builder

- A Postgres check also passes when its result is unknown. With three bills
  filled and one empty, a plain comparison is unknown and lets the row in.
  Count the filled ones with `num_nonnulls`.
- The database keeps microseconds and the browser gets milliseconds. One
  millisecond before or after a count is still on the right side of it.
- JavaScript sorts keys that are numbers upwards. A loop over the keys of the
  bills starts at 50, so the order must come from a list.
- CI runs in UTC and this app is used in Madrid. A test that expects "10:00" or
  "hoy" must build its dates from local parts.
- A hidden value must not be in an `aria-label` or a `title` either.
- An open tab of the old version sends an amount without bills. The server
  answers 400 and saves nothing.

## Left to the builder

The exact look within the style of the other pages, the names inside a file,
and how the window keeps its content while it closes.
