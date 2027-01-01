# Recurrentes, Part 1: Dates, Link and List. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner opens Recurrentes at the start of a month, sees what comes and what is left, corrects one amount, presses once, and every payment is in Registros once, on its right day.

**Architecture:** `lib/recurring/` holds plain functions for the dates, the words, the search for entries and the rows of a month, and a thin layer of queries around them. A new table, `recurring_due_dates`, links each due date that is done to its entry. The server works the month out on each request; the page sends back what the owner saw, and the server saves only when that is still true.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript, zod 4, `@vercel/postgres` (Postgres 15), Jest, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-01-recurring-payments-design.md`. "Design 5" below means its section 5.

**Scope:** part 1 of the design, one draft pull request and one release. Part 2 (12 meses, Ahorro and Libre on all pages) and the pull request that removes `frequency` and `dia` come later. Nothing is built for them, except that `year_total` in Task 4 already counts twelve months.

## Global Constraints

- The repository is public. Only invented payments, shops and amounts in code, tests, docs and commits. Never the address of the app, a key or a connection string.
- No new dependency, no paid service, no AI call.
- Words: a **payment** is a row of Recurrentes, an **entry** is a row of Registros, a **due date** is a day on which a payment comes, a **line** is a row of `recurring_due_dates`.
- A day is a text, `2027-01-31`. Read dates from the database as text (`due_date::text`, `first_dates::text[]`). Never make a `Date` in local time. The day of an entry is its UTC day, as in the rest of the app: `(fecha AT TIME ZONE 'UTC')::date::text`.
- "Today" is `madridToday()`, and only the server asks for it. `components/` may not import that file, so a page hands it over. Such a page is `force-dynamic`, as Capturas is: otherwise it keeps the day of the build.
- `amount` is what an entry gets: on the shared account the owner's half. `importe` is the whole payment. A request and a screen speak of `importe`, the database keeps `amount`.
- An amount from the database is a text. Put `Number()` around it before any sum and before `insertEntryRows`.
- Every route reads the session and takes the user id only from it: 401 without one. `recurring_due_dates` has no user, so each query on it goes through `recurring_records` or `finance_entries` with `user_id`.
- Only `lib/entries/repo.ts` writes `finance_entries`. `__tests__/lib/entries-one-writer.test.ts` checks it.
- `lib/` never imports from `app/` or `components/`. `components/` and `hooks/` import only the files of `lib/` that `.dependency-cruiser.js` lists (near line 150). `components/recurring/` never imports `components/analytics/`.
- Texts for people are Spanish, exactly as quoted here or in the design.
- Only the local Docker database and the test user. Never a production or Neon address in `.env.local`. Never delete the database `unicap-test`.
- An agent never approves the database change for the owner.
- Finish the SQL file, and its name, before the first push. The pull request runs it on the database of the previews. Another text stops that job afterwards, and another name runs it twice.
- Commits follow `AGENTS.md`: conventional, scope mandatory, no `--no-verify`. Use pnpm. Before each commit, `pnpm check` and the task's tests pass. `pnpm lint` can fail for no reason through a shell wrapper: `pnpm exec oxlint --deny-warnings` is the same check.
- `next dev` adds a block to `AGENTS.md`. Restore it with `git checkout -- AGENTS.md` before a commit.

## Review Focus

1. Guardar in two tabs, or twice at the same moment. The second one saves nothing and says "La lista ha cambiado. Revísala y guarda otra vez." Test in Task 9.
2. 00:30 on 1 February in Madrid, when it is still January in UTC. Mes opens February, and February can be saved. Tests in Tasks 8 and 9.
3. A linked entry moves from the shared account to another one, so the entry now holds the whole payment. The payment must not show the double. Test in Task 10.
4. Deshacer after one of the saved entries was already deleted or changed. The rest goes, without an error. Test in Task 9.
5. A wrong month in the address. `?mes=2027-13`, `?mes=abc` and a month more than five years away open the month of today, and `?mes=2026-12` opens January 2027. Test in Task 8.

## Decisions the spec leaves open

- **An entry exactly between two due dates** (the 9th, between the 2nd and the 16th) belongs to the earlier one that is open. So the answer is always the same.
- **In January 2027 the month before is December 2026.** No payment has a due date there, because the change gives each payment its first date in January. So in that one month the days of the rhythm stand for the due dates. Otherwise an entry of 28 December is taken for another payment of 3 January with the same name.
- **The last part of a plan** is found by its own amount too. Example: a plan of 250 € with parts of 100 €. The last part is 50 €, and an entry of 50 € is a sign.
- **Half cents.** Old shared entries are rounded: 6,26 € for a half of 6,255 €. The two count as the same amount.
- **A new date is never before 1 January 2027,** except for "Se repite": there the day of the entry is the first date, and the entry can be from 2026.
- **"2 veces al mes" takes two different days,** and not two days from the 28th on. In February both would fall on the 28th.
- **With two dates, a date that was not touched keeps its first date.** The owner has a payment on the 15th and the 31st, and in February moves the 15th to the 17th. The other one still shows 28 February, and stays on the 31st.
- **"Guardado hasta"** is the last due date that is saved or marked "este mes no".
- **The line about the month before** also names entries that only wait for "Confirmar": "En enero quedan 2 pagos por confirmar".
- **Both names in a row are buttons,** also the one that opens the entry. On a link, ⌘↵ opens a new tab of the browser, and the owner would leave the list instead of saving it.
- **The way back from the edit page** is `volver=mes:2027-01`, read with a strict pattern and never as a path. A payment opens from Registros with `/recurring/all?pago=<id>`.
- **Between Task 7 and Task 11** the branch has no button that saves a month. Both are in the same release.

## File Structure

| New file                                                                | What it is responsible for                                                          |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `lib/recurring/rhythm.ts`                                               | The due dates between two days, and the dates of the form. Pure                     |
| `lib/recurring/words.ts`                                                | "Cada año, 14 mar", "Vendrá el …", the names of days and months. Pure               |
| `lib/recurring/amount.ts`                                               | The whole payment and what is stored of it. Pure                                    |
| `lib/recurring/plan.ts`                                                 | The due dates of a plan that are still to pay, and their amounts. Pure              |
| `lib/recurring/match.ts`                                                | Which entry belongs to which due date. Pure                                         |
| `lib/recurring/sums.ts`                                                 | The five sums of a month, and which month opens. Pure, also used by the page        |
| `types/recurring.ts`                                                    | What the server and the page send each other                                        |
| `lib/recurring/month.ts`                                                | The rows of a month, from payments, entries and lines. Pure                         |
| `lib/recurring/record.ts`                                               | A payment as the screens get it, with its next dates. Pure                          |
| `lib/recurring/request.ts`                                              | The zod schemas of all requests                                                     |
| `lib/recurring/repo.ts`                                                 | The queries on payments and lines                                                   |
| `lib/recurring/load-month.ts`, `save-month.ts`                          | One month, read and saved                                                           |
| `lib/recurring/follow.ts`                                               | The payment takes the amount of its newest entry                                    |
| `app/api/recurring/month/route.ts`, `month/row/route.ts`                | Reading and saving a month; "Este mes no" and "No es este" in one row               |
| `app/recurring/all/page.tsx`                                            | Todos                                                                               |
| `components/ui/pill.ts`                                                 | The look of a tab (`pillClass`, moved out of `components/analytics/kit.tsx`)        |
| `components/recurring/recurring-header.tsx`                             | Title, tabs and "Nuevo"                                                             |
| `components/recurring/rhythm-fields.tsx`, `payment-form-dialog.tsx`     | The fields of "Se repite", and the form in its window, for Mes, Todos and Registros |
| `components/recurring/month-view.tsx`, `month-rows.tsx`, `use-month.ts` | Mes: the page, its rows, and what the owner ticked and typed                        |
| `db/migrations/20270103_add_recurring_due_dates.sql`                    | The database change                                                                 |
| `docs/recurring-payments.md`                                            | The rules of design 1, 5 and 6, for the next person who changes this                |

These files go away: `lib/recurringActions.ts`, `app/api/recurring/generate/route.ts`, `components/recurring/constants.ts` and their tests.

## Order of the work

| Round | Unit                   | Tasks    | Needs                                                        |
| ----- | ---------------------- | -------- | ------------------------------------------------------------ |
| 1     | Dates                  | 1        |                                                              |
| 1     | Database               | 2        |                                                              |
| 2     | Count                  | 3        | Round 1                                                      |
| 3     | Payments               | 4        | Round 2                                                      |
| 3     | Found entries, doubles | 5, 6     | Round 2                                                      |
| 4     | Form and Todos         | 7        | Payments                                                     |
| 4     | The month              | 8, 9, 10 | Round 3                                                      |
| 5     | Mes on the screen      | 11       | Round 4                                                      |
| 5     | "Se repite"            | 12       | Round 4                                                      |
| 6     | Documents              | 13       | Round 5                                                      |
| 7     | Browser                | 14       | All. Alone: a build makes database tests run over their time |

No two units of one round change the same file. A unit that needs the real database starts its own, with `LOCAL_POSTGRES_PORT` and `LOCAL_NEON_PROXY_PORT` of its own (`docs/local-database.md`).

---

### Task 1: Due dates, words and amounts

**Files:**

- Create: `lib/recurring/rhythm.ts`, `lib/recurring/words.ts`, `lib/recurring/amount.ts`, `lib/recurring/plan.ts`
- Modify: `.dependency-cruiser.js`, in the list near line 150: `'^lib/recurring/(rhythm|words|amount|plan|sums)\\.ts$'`. `sums.ts` comes in Task 8
- Test: `__tests__/lib/recurring/rhythm.test.ts`, `words.test.ts`, `amount.test.ts`, `plan.test.ts`, `year.test.ts`

**Interfaces:**

- Consumes: `addDays`, `daysBetween` (`lib/receipts/madrid-date.ts`), `halfOf`, `shouldSplitTransaction` (`lib/utils.ts`).
- Produces:

```ts
// lib/recurring/rhythm.ts
/** The first day that the page knows. Before it there are no lines. */
export const FIRST_DAY = '2027-01-01';
/** The last day that can be typed. */
export const LAST_DAY = '2099-12-31';
export const MAX_EVERY = 60;
export type Unit = 'week' | 'month';
export interface Rhythm {
  every_n: number;
  unit: Unit;
  /** One date, or two for "2 veces al mes". None: nobody has said when it comes. */
  first_dates: readonly string[];
}
export interface Schedule extends Rhythm {
  active: boolean;
  starts_on: string | null;
  ends_on: string | null;
}
/** All days of the rhythm from `from` to `to`, both included, also before the first date. Sorted. */
export function rhythmDays(rhythm: Rhythm, from: string, to: string): string[];
/** THE function: the due dates of a payment from `from` to `to`, both included. */
export function dueDates(payment: Schedule, from: string, to: string): string[];

/** One date field of the form. */
export interface DateField {
  /** What stands in the field now; '' when empty. */
  value: string;
  /** What the form put there when it opened. */
  shown: string;
  /** The first date behind it; null for a new field. */
  first: string | null;
}
/** The first dates to save. A field that was not touched keeps its first date, unless the rhythm changed. */
export function firstDates(
  fields: readonly DateField[],
  sameRhythm: boolean,
): string[];
/** What is wrong with new first dates, or null. `kept` are the first dates of now. */
export function dateProblem(
  rhythm: Rhythm & { ends_on: string | null },
  kept: readonly string[],
  savedUntil: string | null,
): 'missing' | 'out-of-range' | 'saved' | 'same-day' | 'ends-before' | null;

// lib/recurring/words.ts
export function rhythmWords(rhythm: Rhythm): string;
/** "4 ene" */
export function shortDay(day: string): string;
/** "14 mar 2027" */
export function longDay(day: string): string;
/** "Hoy", "Mañana", "5 oct", and with the year when it is another one: "5 may 2028". */
export function nextDay(day: string, today: string): string;
/** "enero" */
export function monthName(mes: string): string;
/** "Enero 2027" */
export function monthTitle(mes: string): string;
/** `more`: others come after these. */
export function comesOn(days: readonly string[], more: boolean): string;

// lib/recurring/amount.ts
interface OnAccount {
  accion: string;
  plataforma_pago: string;
  detalle1: string | null;
}
export function isShared(row: OnAccount): boolean;
/** The whole payment of a stored amount: twice as much on the shared account. */
export function wholeOf(stored: number, row: OnAccount): number;
/** What an entry gets of a whole payment: the half on the shared account. */
export function storedOf(whole: number, row: OnAccount): number;
/** The same stored amount, up to half a cent. */
export function sameStored(a: number, b: number): boolean;

// lib/recurring/plan.ts
/** What the open due dates of a plan still cost, in order. The last one takes the rest. */
export function planPayments(
  open: readonly string[],
  whole: number,
  left: number,
): { due_date: string; importe: number }[];
```

Decisions:

- `rhythmDays` counts each day from the first date, never from the day before, and jumps to `from` by the number of periods. It must not walk from the first date.
- `dueDates` applies each first date to its own row of days: with 2 and 16 January, the row of the 16th starts on the 16th.
- `dateProblem` checks only the dates that are not in `kept`, in this order: `missing` (no date, or an empty one, such as the second of "2 veces al mes"), `out-of-range` (before `FIRST_DAY` or after `LAST_DAY`), `saved` (not later than `savedUntil`), `same-day` (two dates on the same day of the month, or both from the 28th on), `ends-before` (`ends_on` before the first of them).
- `sameStored` compares in half cents: `Math.abs(Math.round(a * 200) - Math.round(b * 200)) <= 1`.
- `words.ts` has its own lists of month and weekday names, so that the server and every browser write the same: "sep", and not "sept".

- [ ] **Step 1: Write the failing tests for the due dates**

`monthly(...dates)` in the tests is `{ every_n: 1, unit: 'month', first_dates: dates, active: true, starts_on: null, ends_on: null }`.

```ts
it.each([
  ['the last day of each month', monthly('2027-01-31'), '2027-01-01', '2027-04-30',
    ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']],
  ['29 February every year', { ...monthly('2028-02-29'), every_n: 12 }, '2028-01-01', '2032-12-31',
    ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']],
  ['every 2 weeks over the end of a year', { ...monthly('2027-12-17'), every_n: 2, unit: 'week' }, '2027-12-17', '2028-01-31',
    ['2027-12-17', '2027-12-31', '2028-01-14', '2028-01-28']],
  ['two first dates', monthly('2027-01-02', '2027-01-16'), '2027-01-01', '2027-02-28',
    ['2027-01-02', '2027-01-16', '2027-02-02', '2027-02-16']],
  ['the first and the last day count', monthly('2027-01-01'), '2027-02-01', '2027-03-01', ['2027-02-01', '2027-03-01']],
  ['a paused payment', { ...monthly('2027-01-14'), active: false }, '2027-01-01', '2027-12-31', []],
  ['one that goes on after a pause', { ...monthly('2027-01-14'), starts_on: '2027-04-20' }, '2027-01-01', '2027-06-30',
    ['2027-05-14', '2027-06-14']],
  ['one that ends', { ...monthly('2027-01-07'), ends_on: '2027-03-07' }, '2027-01-01', '2027-12-31',
    ['2027-01-07', '2027-02-07', '2027-03-07']],
  ['one without a date', monthly(), '2027-01-01', '2027-12-31', []],
])('%s', (_name, payment, from, to, days) => {
  expect(dueDates(payment, from, to)).toEqual(days);
});

it('goes on before the first date when asked for the rhythm', () => {
  const quarterly = { every_n: 3, unit: 'month', first_dates: ['2027-01-20'] } as const;
  expect(rhythmDays(quarterly, '2026-06-01', '2027-04-30')).toEqual(
    ['2026-07-20', '2026-10-20', '2027-01-20', '2027-04-20']);
});

it('keeps the 31st when only the other date is moved', () => {
  const fields = [
    { value: '2027-02-17', shown: '2027-02-15', first: '2027-01-15' },
    { value: '2027-02-28', shown: '2027-02-28', first: '2027-01-31' },
  ];
  expect(firstDates(fields, true)).toEqual(['2027-02-17', '2027-01-31']);
  expect(firstDates(fields, false)).toEqual(['2027-02-17', '2027-02-28']);
});

it.each([
  ['missing', [], [], null],
  ['out-of-range', ['2026-12-31'], [], null],
  ['out-of-range', ['0202-03-14'], [], null], // a year that is being typed
  ['saved', ['2027-01-20'], [], '2027-01-20'],
  ['same-day', ['2027-01-28', '2027-02-28'], [], null],
  ['ends-before', ['2027-07-01'], [], null], // ends_on is 30 June 2027
  [null, ['2026-03-14'], ['2026-03-14'], '2026-03-14'], // kept, from "Se repite"
])('says %s', (problem, dates, kept, savedUntil) => { … });
```

- [ ] **Step 2: Write the failing tests for words, amounts and plans**

```ts
it.each([
  [1, 'month', ['2027-01-14'], 'Cada mes, día 14'],
  [1, 'month', ['2027-01-02', '2027-01-16'], '2 veces al mes, días 2 y 16'],
  [3, 'month', ['2027-01-20'], 'Cada 3 meses, día 20'],
  [12, 'month', ['2027-03-14'], 'Cada año, 14 mar'],
  [24, 'month', ['2028-05-05'], 'Cada 2 años, 5 may'],
  [1, 'week', ['2027-01-04'], 'Cada semana, los lunes'],
  [2, 'week', ['2027-01-15'], 'Cada 2 semanas, los viernes'],
  [12, 'month', [], 'Cada año'],
])('every %s %s from %j', (every_n, unit, first_dates, words) => { … rhythmWords … });

expect(nextDay('2027-10-05', '2027-01-05')).toBe('5 oct');
expect(nextDay('2028-05-05', '2027-01-05')).toBe('5 may 2028');
expect(monthTitle('2027-01')).toBe('Enero 2027');
expect(comesOn(['2027-03-14', '2028-03-14', '2029-03-14'], true)).toBe(
  'Vendrá el 14 mar 2027, el 14 mar 2028, el 14 mar 2029…');
expect(comesOn(['2027-01-07', '2027-02-07'], false)).toBe('Vendrá el 7 ene 2027 y el 7 feb 2027.');
expect(comesOn([], false)).toBe('Ya no vendrá más.');

const shared = { accion: 'Gasto', plataforma_pago: 'Joyntlanda', detalle1: null };
expect(storedOf(12.51, shared)).toBe(6.255);
expect(wholeOf(6.255, shared)).toBe(12.51);
expect(sameStored(6.26, 6.255)).toBe(true);
expect(sameStored(42.01, 42)).toBe(false);

expect(planPayments(['2027-01-07', '2027-02-07', '2027-03-07', '2027-04-07'], 100, 250)).toEqual([
  { due_date: '2027-01-07', importe: 100 },
  { due_date: '2027-02-07', importe: 100 },
  { due_date: '2027-03-07', importe: 50 },
]);
expect(planPayments(['2027-01-07'], 100, 0)).toEqual([]);
```

- [ ] **Step 3: Write the failing test for the year 2027**

`year.test.ts` adds the due dates of the 30 invented payments below, month by month: the owner's half of the shared one, and `planPayments` with 200 € left for the plan. The numbers of each month were counted in two ways before this plan was written, with and without this code.

| Payments of 2027, every month from                                                                                                                                                                                                                                                                               | Kind      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| Nómina 1100 (15 and 31 Jan)                                                                                                                                                                                                                                                                                      | Ingreso   |
| Alquiler 850 (1 Jan), Comunidad 69.90 (5 Jan), Luz 48 (12 Jan), Internet 42 (3 Jan), Gimnasio 35 (31 Jan), Música 10.99 (8 Jan), Nube 2.99 (22 Jan), Películas 13.99 (18 Jan, paused), Cuota autónomo 230 (31 Jan), Robot de cocina 100 (7 Jan, a plan with 200 left), Súper compartido 200 (10 Jan, Joyntlanda) | Gasto     |
| Fondo indexado 300 (2 Jan)                                                                                                                                                                                                                                                                                       | Inversión |

Other rhythms:

- Every 2 months: Agua 36 (20 Jan). Every 2 weeks: Limpieza 30 (8 Jan). Every week: Cripto 25, Inversión (4 Jan).
- Every year: Paga extra de junio 1800, Ingreso (30 Jun); Paga extra de diciembre 1800, Ingreso (20 Dec); IVA 600, four payments (30 Jan, 20 Apr, 20 Jul, 20 Oct); Seguro coche 420 (14 Mar); Seguro hogar 185 (2 Sep); IBI 310, two payments (1 Jun, 1 Nov); Dominio web 14 (27 Oct); Compras Plus 55 (9 Jul); Plan de pensiones 500, Inversión (15 Dec).
- Every 2 years: Antivirus 60 (5 May 2028).

```ts
// income, expenses, investment
expect(byMonth).toEqual([
  [2200, 2184.88, 400],
  [2200, 1548.88, 400],
  [2200, 1904.88, 425],
  [2200, 2078.88, 400],
  [2200, 1484.88, 425],
  [4000, 1758.88, 400],
  [2200, 2139.88, 400],
  [2200, 1448.88, 425],
  [2200, 1669.88, 400],
  [2200, 2092.88, 400],
  [2200, 1794.88, 425],
  [4000, 1448.88, 900],
]);
expect(year).toEqual([30000, 21556.56, 5400]);
```

- [ ] **Step 4: Run them**

Run: `pnpm exec jest __tests__/lib/recurring`
Expected: FAIL, the modules do not exist.

- [ ] **Step 5: Implement the four files, and add them to `.dependency-cruiser.js`** with the comment "Pure rules of Recurrentes: no db or server import."

- [ ] **Step 6: Run the tests, `pnpm check`, and commit**

```bash
git add lib/recurring __tests__/lib/recurring .dependency-cruiser.js
git commit -m "refactor(recurring): work out the due dates of a payment in one function"
```

---

### Task 2: The database change

**Files:**

- Create: `db/migrations/20270103_add_recurring_due_dates.sql`
- Modify: `scripts/db/every-table.ts:37-46`, `scripts/seed-db.ts:26-70` and `:137-152`, `scripts/reset-test-user-data.ts:131-192`
- Modify: `scripts/db/change/test/check.test.mjs:160` and `:274`, `scripts/db/change/test/trial.test.mjs:108`
- Test: `__tests__/integration/recurring-rhythm-db.test.ts`

**Interfaces:**

- Produces: the columns `every_n`, `unit`, `first_dates`, `starts_on`, `ends_on`, `refused_entries` of `recurring_records`, and the table `recurring_due_dates`.

This file was tried on 1 January 2027 on an empty Postgres 15 with invented rows, through `scripts/db/change/run.sh`. The report said "Old rows: all kept, none changed" and "Goes away: nothing". Take it as it is. The date in its name must be later than the newest file of `main`. It does not have to be the day of the merge.

```sql
-- A payment of Recurrentes now says when it comes: every N weeks or months, counted
-- from one or two first dates. Until now it had only a word and a day of the month.
-- A new table says which due dates are done, and with which entry.
ALTER TABLE recurring_records
  ADD COLUMN every_n SMALLINT,
  ADD COLUMN unit VARCHAR(5),
  ADD COLUMN first_dates DATE[] NOT NULL DEFAULT '{}',
  ADD COLUMN starts_on DATE,
  ADD COLUMN ends_on DATE,
  ADD COLUMN refused_entries TEXT[] NOT NULL DEFAULT '{}';

-- The payments of now. A monthly one gets its day in January 2027. A yearly or a weekly
-- one gets no date: nobody stored its month or its weekday, so the page asks for it.
UPDATE recurring_records
   SET every_n = CASE frequency WHEN 'biweekly' THEN 2 WHEN 'yearly' THEN 12 ELSE 1 END,
       unit = CASE WHEN frequency IN ('weekly', 'biweekly') THEN 'week' ELSE 'month' END,
       first_dates = CASE frequency WHEN 'monthly' THEN ARRAY[make_date(2027, 1, dia)] ELSE '{}' END;

ALTER TABLE recurring_records
  ALTER COLUMN every_n SET NOT NULL,
  ALTER COLUMN unit SET NOT NULL,
  ADD CONSTRAINT recurring_records_rhythm_check CHECK (
    every_n BETWEEN 1 AND 60 AND unit IN ('week', 'month')
    AND cardinality(first_dates) <= 2 AND array_position(first_dates, NULL) IS NULL);

-- The version that is live knows only the word and the day. It may save them for some
-- minutes more, or again after a step back. This keeps both ways the same, until the
-- columns `frequency` and `dia` go away.
CREATE FUNCTION same_rhythm() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.every_n IS NULL
     OR (TG_OP = 'UPDATE' AND (NEW.frequency, NEW.dia) IS DISTINCT FROM (OLD.frequency, OLD.dia)) THEN
    -- Saved by the old version.
    NEW.every_n := CASE NEW.frequency WHEN 'biweekly' THEN 2 WHEN 'yearly' THEN 12 ELSE 1 END;
    NEW.unit := CASE WHEN NEW.frequency IN ('weekly', 'biweekly') THEN 'week' ELSE 'month' END;
    NEW.first_dates := CASE NEW.frequency WHEN 'monthly' THEN ARRAY[make_date(2027, 1, NEW.dia)] ELSE '{}' END;
  ELSE
    -- Saved by the new version: the nearest word that the old one knows.
    NEW.frequency := CASE
      WHEN NEW.unit = 'week' AND NEW.every_n = 1 THEN 'weekly'
      WHEN NEW.unit = 'week' OR cardinality(NEW.first_dates) = 2 THEN 'biweekly'
      WHEN NEW.every_n < 4 THEN 'monthly'
      ELSE 'yearly' END;
    NEW.dia := coalesce(extract(day FROM NEW.first_dates[1]), NEW.dia);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER same_rhythm BEFORE INSERT OR UPDATE ON recurring_records
  FOR EACH ROW EXECUTE FUNCTION same_rhythm();

-- One line for each due date that is done: with its entry, or without one for
-- "este mes no". `found` is true when the entry was there before "Guardar".
CREATE TABLE recurring_due_dates (
  record_id UUID NOT NULL REFERENCES recurring_records (id) ON DELETE CASCADE,
  due_date DATE NOT NULL,
  entry_id VARCHAR(255) UNIQUE REFERENCES finance_entries (id) ON DELETE CASCADE,
  found BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  PRIMARY KEY (record_id, due_date)
);
```

Decisions:

- The new version never names `frequency` or `dia`, in no query. The trigger fills them. So the second pull request can remove them without touching the code.
- The three scripts insert `every_n`, `unit` and `first_dates` instead of `frequency` and `dia`. `every-table.ts` also gives `starts_on`, `ends_on` and `refused_entries` a value, and adds the line `(Gimnasio, 2027-01-10, 'every-table', true)`.
- Three lines of the tests for `run.sh` count on today's tables. With the new one they must say "in 15 tables" (`check.test.mjs:160`), "in 12 tables" (`trial.test.mjs:108`), and `TRUNCATE recurring_records CASCADE` (`check.test.mjs:274`), because Postgres refuses to empty a table that another one points to. The example in `docs/database-changes.md:163` stays.

- [ ] **Step 1: Write the failing database test**

`describeDb` from `./real-database`, with an invented user of its own. `row(name)` reads `frequency, dia, every_n, unit, first_dates::text[]`.

```ts
it('takes what the old version saves', async () => {
  // INSERT with frequency and dia only
  expect(await row('monthly 12')).toEqual(['monthly', 12, 1, 'month', ['2027-01-12']]);
  expect(await row('yearly 9')).toEqual(['yearly', 9, 12, 'month', []]);
  // UPDATE SET dia = 15, as after a step back
  expect(await row('monthly 12')).toEqual(['monthly', 15, 1, 'month', ['2027-01-15']]);
});
it.each([
  [3, 'month', ['2027-01-20'], 'monthly', 20],
  [12, 'month', ['2027-03-14'], 'yearly', 14],
  [1, 'month', ['2027-01-02', '2027-01-16'], 'biweekly', 2],
  [1, 'week', ['2027-01-04'], 'weekly', 4],
])('gives the old version the nearest word: %s %s', …);
it('keeps the rhythm when the old version saves only another name', …);
it('refuses a second entry for a due date, and a second due date for an entry', …); // both 23505
it('drops the line with its entry, and the lines with their payment', async () => { … the entry itself stays … });
```

- [ ] **Step 2: Run it**

Run: `pnpm db:start && pnpm db:migrate`, then `DB_TEST=1 node --env-file-if-exists=.env.local node_modules/jest/bin/jest.js recurring-rhythm-db`
Expected: FAIL, column "every_n" does not exist.

- [ ] **Step 3: Add the SQL file, change the scripts and the three lines**

- [ ] **Step 4: Run everything that stands on the structure**

Run `pnpm db:migrate`, `pnpm reset:test`, `pnpm test:db` and `pnpm test:change`.
Expected: PASS. `pnpm db:migrate` prints "Old rows all kept, none changed".

- [ ] **Step 5: Commit, and then run `scripts/ci/try-new-files.sh origin/main`.** It reads the file from the commit, and runs the tests of the live version on the new structure. Expected: PASS.

```bash
git add db/migrations scripts __tests__/integration/recurring-rhythm-db.test.ts
git commit -m "refactor(db): keep the dates of a payment and a line for each due date"
```

---

### Task 3: Read the payments, and count by the link

**Files:**

- Create: `lib/recurring/repo.ts`
- Modify: `lib/entries/payments.ts:7-97`
- Test: `__tests__/integration/entry-fields-db.test.ts` (new cases after line 491; `insertRecord` at line 79 gets `every_n`, `unit`, `first_dates` and a link)

**Interfaces:**

- Consumes: `Schedule` (Task 1), the structure of Task 2, `Queryable`, `withPool` (`lib/db.ts`).
- Produces:

```ts
// lib/recurring/repo.ts
export interface DueDateLine {
  due_date: string;
  entry_id: string | null;
  found: boolean;
}
/** A payment as the database holds it, with its lines by due date. */
export interface Payment extends Schedule {
  id: string;
  name: string;
  accion: 'Ingreso' | 'Gasto' | 'Inversión';
  tipo: string;
  detalle1: string;
  detalle2: string;
  quien: string;
  tags: string[];
  plataforma_pago: string;
  /** What an entry gets: on the shared account the owner's half. */
  amount: number;
  cuenta_pagos: boolean;
  /** Null without a known end, and always when `cuenta_pagos` is off. */
  plan_total: number | null;
  refused_entries: string[];
  lines: DueDateLine[];
}
/** All payments of a user, by name. Inside `db` when given. */
export async function listPayments(
  userId: string,
  db?: Queryable,
): Promise<Payment[]>;

// lib/entries/payments.ts
export interface CountedEntry {
  id: string;
  dia: string;
  /** The whole payment. */
  whole: number;
}
/** For each payment that counts, its entries, the oldest first. */
export async function countedEntries(
  userId: string,
  db?: Queryable,
): Promise<Map<string, CountedEntry[]>>;
// withPaymentCounts(entries, userId, db?) keeps its signature and its answer.
```

`findPaymentCounts` and `countedEntries` share one query. It was tried on 1 January 2027: 40 ms for 20,000 entries and 20 payments.

```sql
SELECT DISTINCT ON (e.id)
       e.id, e.fecha, e.created_at, r.id AS record_id, r.plan_total AS total,
       CASE WHEN e.accion = 'Gasto'
             AND (LOWER(e.plataforma_pago) = 'joyntlanda' OR e.detalle1 ILIKE '%joyntlanda%')
            THEN e.cantidad * 2 ELSE e.cantidad END AS entera
  FROM finance_entries e
  LEFT JOIN recurring_due_dates d ON d.entry_id = e.id
  JOIN recurring_records r
    ON r.user_id = $1 AND r.cuenta_pagos
   -- With a link an entry counts only for its payment, else by its name.
   AND CASE WHEN d.entry_id IS NULL
            THEN r.name = e.que AND r.accion = e.accion AND e.id <> ALL (r.refused_entries)
            ELSE r.id = d.record_id END
 WHERE e.user_id = $1
 -- Old payments can share a name. The one with the larger total gets the entry.
 ORDER BY e.id, r.plan_total DESC NULLS LAST, r.created_at, r.id
```

`findPaymentCounts` then numbers with `ROW_NUMBER()` and `SUM(entera)` over `(PARTITION BY record_id ORDER BY fecha, created_at, id ROWS UNBOUNDED PRECEDING)` and keeps the ids that were asked for. The comment about `shouldSplitTransaction` stays.

- [ ] **Step 1: Write the failing tests**

```ts
it('counts an entry with a link only for its payment', async () => {
  // "Robot de cocina" counts, total 1200. r1 and r2 by name. l1 has the link and is called "Robot".
  // o1 is called "Robot de cocina" and is linked to another payment, which does not count.
  expect(await counts(['r1', 'r2', 'l1', 'o1'])).toEqual({
    r1: { numero: 1, pagado: 100, total: 1200 },
    r2: { numero: 2, pagado: 200, total: 1200 },
    l1: { numero: 3, pagado: 300, total: 1200 },
    o1: null,
  });
});
it('goes on counting the linked entries after the payment gets another name', …); // l1: numero 1, pagado 100
it('does not count a refused entry', …);
it('never counts an entry twice when two payments share a name and each has a link', …);
it('gives each payment its entries with the whole amount', …); // countedEntries, one on Joyntlanda: 50 stored, whole 100
it('reads a payment with its dates as text and its lines by due date', async () => {
  expect((await listPayments(USER))[0]).toMatchObject({
    amount: 6.255, first_dates: ['2027-01-31'], starts_on: null,
    lines: [{ due_date: '2027-01-31', entry_id: 'l1', found: true }, { due_date: '2027-02-28', entry_id: null, found: false }],
  });
});
```

- [ ] **Step 2: Run them**

Run: `DB_TEST=1 node --env-file-if-exists=.env.local node_modules/jest/bin/jest.js entry-fields-db`
Expected: FAIL. The cases of today still pass.

- [ ] **Step 3: Implement.** `listPayments` makes the lines with `json_agg` in one query, and `Number()` of `amount` and `plan_total`.

- [ ] **Step 4: Run them again, `pnpm exec jest entries-payments`, `pnpm check`, and commit**

```bash
git add lib/recurring/repo.ts lib/entries/payments.ts __tests__/integration/entry-fields-db.test.ts
git commit -m "refactor(recurring): count a payment by the link of its entry"
```

---

### Task 4: Save a payment with its dates

Nothing on screen uses this before Task 7.

**Files:**

- Create: `types/recurring.ts`, `lib/recurring/request.ts`, `lib/recurring/record.ts`
- Modify: `lib/recurring/repo.ts`
- Test: `__tests__/lib/recurring/request.test.ts`, `record.test.ts`, `__tests__/integration/recurring-payments-db.test.ts`

**Interfaces:**

- Consumes: Tasks 1 and 3, `withCaptureLock` (`lib/captures/repo.ts`), `normalizeTags`, `foldText`.
- Produces:

```ts
// types/recurring.ts. It imports nothing from lib/.
/** A payment as the screens get it: each field of `Payment` but `lines` and `refused_entries`, and these. */
export interface PaymentRecord {
  // … the fields of `Payment`, written out
  /** For each first date its first due date that is open; null when none comes any more. */
  next_dates: (string | null)[];
  /** The last day, when it has an end or its plan has a total. */
  last_date: string | null;
  /** The last due date that is saved or skipped. */
  saved_until: string | null;
  /** What "Contar pagos" has counted so far, in whole payments. 0 when it does not count. */
  paid: number;
  /** The owner's part of all due dates of the next 12 months, this month included. */
  year_total: number;
}
/** A payment as the form sends it. */
export interface PaymentInput {
  name: string; accion: 'Ingreso' | 'Gasto' | 'Inversión'; tipo: string; detalle1: string; detalle2: string;
  quien: string; importe: number; active: boolean; plataforma_pago: string; tags: string[];
  cuenta_pagos: boolean; plan_total: number | null;
  every_n: number; unit: 'week' | 'month'; first_dates: string[]; ends_on: string | null;
}

// lib/recurring/record.ts
export function toRecord(payment: Payment, counted: readonly CountedEntry[], today: string): PaymentRecord;

// lib/recurring/request.ts
export const paymentSchema: z.ZodType<PaymentInput>;
export const newPaymentSchema;     // paymentSchema and entry_id?: string (from "Se repite")
export const changedPaymentSchema; // paymentSchema and id: uuid

// lib/recurring/repo.ts
/** A sentence for the form, and the status of the answer. */
export interface Refusal { error: string; status: 404 | 409 | 422 }
export async function createPayment(input: PaymentInput & { entry_id?: string }, userId: string): Promise<{ id: string } | Refusal>;
export async function updatePayment(id: string, input: PaymentInput, userId: string, today: string): Promise<{ id: string } | Refusal>;
export async function deletePayment(id: string, userId: string): Promise<boolean>;
```

The schema, on top of today's rules for tags and `plan_total` (`readCountingFields` in `app/api/recurring/route.ts:57`):

- `importe` from 0.01 to 9,999,999.99, rounded to cents. `name` and `tipo` are trimmed and not empty. Lengths as in the table: 255, 100 for `tipo`, 50 for `plataforma_pago`.
- `every_n` from 1 to `MAX_EVERY`. Two `first_dates` only with 1 `month`. Each date is a real day (`isCalendarDate`).
- `quien` is 'Yo' and `plataforma_pago` is 'any' when left out or empty. `plan_total` is null when `cuenta_pagos` is off.

Saving, all inside `withCaptureLock`:

1. `amount` is `storedOf(importe, input)`.
2. `dateProblem` with the first dates of now as `kept` when `every_n` and `unit` are the same, else with none. An old payment without a date may stay without one. A problem is a 422:

| Problem        | `error`                                                          |
| -------------- | ---------------------------------------------------------------- |
| `missing`      | "Di cuándo es el próximo pago."                                  |
| `out-of-range` | "Elige un día entre el 1 ene 2027 y el 31 dic 2099."             |
| `saved`        | "Ya está guardado hasta el 20 ene 2027. Elige un día posterior." |
| `same-day`     | "Elige dos días distintos del mes."                              |
| `ends-before`  | "Termina antes del próximo pago."                                |

3. A payment that counts needs a name of its own within its kind. Compare with `foldText`, also with paused payments. Check it for a new payment, and for an old one only when its name, its kind or "Contar pagos" changes. 409: "Ya hay un pago que se llama «Robot de cocina», y uno de los dos cuenta sus pagos. Dale otro nombre."
4. `starts_on`: unchanged while the dates are the same. Today, when a paused payment goes on with the same dates. With new dates it is empty, and when one of two first dates is kept, the earlier one of `starts_on` and the new date.
5. `entry_id`: the entry must be the user's (404: "Esta entrada ya no existe.") and without a link (409: "Esta entrada ya es de un pago recurrente."). Its day is `kept` and `saved_until` for step 2. Store the payment and the line `(day of the entry, entry_id, found = true)` together, also when the owner typed another first date.

`toRecord`:

- `next_dates`: from `FIRST_DAY` on, without the lines, with the same place as in `first_dates`. Looking 61 months past the later one of today and the first date is enough. For a paused payment: as if it went on today. For a plan with a total only the due dates that `planPayments` gives, with `plan_total` minus `paid`.
- `last_date`: the last due date that `planPayments` gives within 30 years, or `ends_on`, whichever comes first.
- `year_total`: in cents, from the first day of this month to the last day of the eleventh month after it. "Este mes no" counts nothing. A paused payment gives 0.

- [ ] **Step 1: Write the failing tests for the schema and `toRecord`**

```ts
expect(paymentSchema.safeParse({ ...OK, importe: 0 }).success).toBe(false);
expect(paymentSchema.parse({ ...OK, importe: 12.345 }).importe).toBe(12.35);
expect(paymentSchema.safeParse({ ...OK, every_n: 61 }).success).toBe(false);
expect(
  paymentSchema.safeParse({
    ...OK,
    every_n: 3,
    first_dates: ['2027-01-02', '2027-01-16'],
  }).success,
).toBe(false);
expect(
  paymentSchema.safeParse({ ...OK, first_dates: ['2027-02-30'] }).success,
).toBe(false);

// today is 2027-02-05
// Gimnasio, day 31, January saved
expect(toRecord(gym, [], today)).toMatchObject({
  next_dates: ['2027-02-28'],
  saved_until: '2027-01-31',
  last_date: null,
});
// Nómina, 2 and 16; 2 January saved, 16 January open
expect(toRecord(salary, [], today).next_dates).toEqual([
  '2027-02-02',
  '2027-01-16',
]);
// Robot de cocina, 100 on the 7th, total 1200, ten counted entries. 7 January is open, but before this month.
expect(toRecord(robot, tenEntries, today)).toMatchObject({
  next_dates: ['2027-01-07'],
  last_date: '2027-02-07',
  paid: 1000,
  year_total: 100,
});
// the same with twelve counted entries
expect(toRecord(robot, twelve, today).next_dates).toEqual([null]);
// Seguro coche without a date
expect(toRecord(insurance, [], today)).toMatchObject({
  first_dates: [],
  next_dates: [],
  year_total: 0,
});
// Súper compartido, stored 100: twelve times the half
expect(toRecord(shared, [], today).year_total).toBe(1200);
// paused, day 14: the next one from today on
expect(toRecord({ ...music, active: false }, [], today).next_dates).toEqual([
  '2027-02-14',
]);
```

- [ ] **Step 2: Write the failing database tests**

```ts
it('stores the half of a shared payment', …);                       // importe 12.51 on Joyntlanda: amount 6.255
it('changes nothing of the dates when only the amount is corrected', …); // day 31 in February stays 2027-01-31
it('counts again from a new date, after what is saved', …);         // 20 Jan saved: 2027-01-20 is refused (422), 2027-02-22 is taken
it('asks for no month of the pause', …);                            // on again on 20 April: starts_on 2027-04-20, next 14 May
it('refuses the name of a payment that counts', …);                 // "robot de COCINA", 409; another kind is fine
it('leaves an old pair with the same name alone when only the amount changes', …);
it('stores a payment and the link to its entry, or nothing', …);    // entry of 14 Mar 2026, every year: line 2026-03-14, next 2027-03-14
it('refuses the entry of another user, and one that has a link', …); // 404 and 409, and no payment is stored
it('cannot change or delete the payment of another user', …);
it('leaves the entries when a payment is deleted', …);
```

- [ ] **Step 3: Run both, see them fail, implement, run them again**

Run: `pnpm exec jest __tests__/lib/recurring` and `DB_TEST=1 node --env-file-if-exists=.env.local node_modules/jest/bin/jest.js recurring-payments-db`
Expected: FAIL, then PASS.

- [ ] **Step 4: `pnpm check`, and commit**

```bash
git add types/recurring.ts lib/recurring __tests__/lib/recurring __tests__/integration/recurring-payments-db.test.ts
git commit -m "refactor(recurring): save a payment with its dates and its first entry"
```

---

### Task 5: Which entry belongs to which due date

**Files:**

- Create: `lib/recurring/match.ts`
- Test: `__tests__/lib/recurring/match.test.ts`

**Interfaces:**

- Consumes: `rhythmDays`, `dueDates`, `FIRST_DAY`, `storedOf`, `wholeOf`, `sameStored`, `foldText`, the type `CountedEntry`.
- Produces:

```ts
export const DAYS_BEFORE = 10;
export const DAYS_AFTER = 14;
/** What the rule needs of a payment. `Payment` of lib/recurring/repo.ts fits. */
export interface PaymentToMatch extends Schedule {
  id: string;
  name: string;
  accion: string;
  plataforma_pago: string;
  detalle1: string;
  detalle2: string;
  amount: number;
  plan_total: number | null;
  refused_entries: readonly string[];
  lines: readonly { due_date: string; entry_id: string | null }[];
}
/** An entry without a link. */
export interface EntryToMatch {
  id: string;
  dia: string;
  que: string;
  accion: string;
  plataforma_pago: string;
  detalle1: string | null;
  detalle2: string | null;
  cantidad: number;
}
export interface Found {
  record_id: string;
  due_date: string;
  entry_id: string;
}

/** True when an entry of `dia` can be the one of `dueDate`: near enough, and no other due date is nearer. */
export function fitsDueDate(
  payment: Pick<PaymentToMatch, 'every_n' | 'unit' | 'first_dates' | 'lines'>,
  dueDate: string,
  dia: string,
): boolean;

/** What the app would store for the due date of this entry: `amount`, or what the plan still leaves. Never under 0. */
export function proposedStored(
  payment: Pick<
    PaymentToMatch,
    'amount' | 'plan_total' | 'accion' | 'plataforma_pago' | 'detalle1'
  >,
  counted: readonly CountedEntry[],
  entryId: string,
): number;

/** The entries for the open due dates up to `to`, by due date. Each entry and each due date once. */
export function matchEntries(
  payments: readonly PaymentToMatch[],
  entries: readonly EntryToMatch[],
  counted: ReadonlyMap<string, readonly CountedEntry[]>,
  to: string,
): Found[];
```

The rule (design 5), tried on 1 January 2027 with the cases below:

1. **The days to compare with** in `fitsDueDate` are the days of the rhythm around the entry, without start, end or pause, and all lines. The days before a first date do not count when the payment has a line before it: then the date was changed, and the lines stand for that time.
2. **Open due dates:** `dueDates` from `FIRST_DAY` to `to`, without the lines. And for an active payment the days of its rhythm in December 2026, as a place to put the entries of that month. They are not in the answer.
3. **Pairs:** same kind, same name (`foldText` of the trimmed texts), not refused, `fitsDueDate`, and at least one sign: the same Nota, the same Comercio (`foldText`, and an empty one is no sign), or the same amount.
4. **The amount that the app would store** is `proposedStored`: `amount`, and for a plan with a total at most what the total leaves without this entry itself: `storedOf(Math.min(whole, plan_total - what the other counted entries paid), payment)`. An amount of 0 € is never a sign.
5. Take the pairs by most signs, then nearest day, then earliest due date, then the ids. A pair with a used entry or a used due date is skipped.

- [ ] **Step 1: Write the failing tests.** `cripto(more)` is an Inversión of 25 € every month from 12 January, `to` is 28 February.

```ts
it.each([
  ['10 days before', '2027-01-02', true],
  ['11 days before', '2027-01-01', false],
  ['14 days after', '2027-01-26', true],
  ['15 days after', '2027-01-27', false],
])('%s', (_name, dia, fits) =>
  expect(fitsDueDate(cripto(), '2027-01-12', dia)).toBe(fits),
);
```

| Case                                                                          | Entries                                                 | Found                                               |
| ----------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------- |
| Each sign alone: same Nota, same Comercio, same amount                        | one on 12 Jan                                           | yes, three times                                    |
| No sign: another amount, and both Comercios empty                             | 30 € on 12 Jan                                          | none                                                |
| Name "CRÍPTO " and Comercio "kraken" for "Cripto" and "Kraken"                | one on 12 Jan                                           | yes                                                 |
| Another kind, or refused                                                      | one on 12 Jan                                           | none                                                |
| The better of two                                                             | 12 Jan with the amount; 15 Jan with amount and Comercio | 12 Jan gets the one of 15 Jan                       |
| Every Monday from 4 Jan, over the end of the month                            | 4, 12 and 25 Jan, 1 Feb                                 | 4, 11 and 25 Jan, 1 Feb                             |
| Every Friday from 15 Jan (it starts)                                          | 8 Jan                                                   | none                                                |
| Two payments with this name, on the 25th and on the 1st                       | 1 Feb                                                   | the one of 1 Feb, not 25 Jan                        |
| Two payments with this name, on the 28th and on the 3rd                       | 28 Dec 2026                                             | none: not 3 Jan                                     |
| On the 2nd and the 16th                                                       | 9 Jan                                                   | 2 Jan                                               |
| The date changed: line 20 Jan, now from 22 Feb                                | day 22 Jan                                              | `fitsDueDate` is true for 20 Jan                    |
| A plan of 250 with parts of 100, two paid, the third entry counts by its name | 50 € on 8 Mar, due 7 Mar                                | yes. An entry of 80 € while 300 are left is no sign |
| A shared payment of 12.51, stored 6.255                                       | 6.26 and 6.27 on the shared account                     | only the one of 6.26                                |
| A paused payment                                                              | one on 12 Jan                                           | none                                                |

- [ ] **Step 2: Run `pnpm exec jest recurring/match`, see it fail, implement, run it again**

- [ ] **Step 3: `pnpm check`, and commit**

```bash
git add lib/recurring/match.ts __tests__/lib/recurring/match.test.ts
git commit -m "refactor(recurring): find the entry of a due date"
```

---

### Task 6: A screenshot or an agent after the list

**Files:**

- Modify: `lib/receipts/dedupe.ts:20-45`, `:174-205` and `:230-277`, `lib/captures/process.ts:250-265`, `lib/agent/save.ts:201-220`
- Test: `__tests__/lib/receipts-dedupe.test.ts`, `__tests__/integration/captures-db.test.ts`, `__tests__/integration/agent-db.test.ts`

**Interfaces:**

- Consumes: `listPayments` (Task 3), `fitsDueDate` (Task 5).
- Produces: `ReceiptCandidate.byDueDate?: boolean`: "An entry of Recurrentes also fits on the days that are right for its due date. Left out for a photo: there a match is the end."

Decisions:

- With `byDueDate`, a private helper asks `listPayments(userId, db)` and keeps the entries whose line fits the day of the candidate. Their ids go into the query as a second way through the condition on the day, and `receiptMatchScore` gets a third parameter, `dueDateFits = false`, that skips only the comparison of days. Kind, amount and names are checked as today.
- The condition on the day compares days: `fecha >= ($2::date - 1) AT TIME ZONE 'UTC' AND fecha < ($2::date + 2) AT TIME ZONE 'UTC'`. `$2` is the day of the candidate. This is the correction for an entry at midnight of the day before, and it is right for all three callers.
- `lib/captures/process.ts` and `lib/agent/save.ts` pass `byDueDate: true`. The agent keeps `maxDayDifference: 0` for all other entries. `app/api/ai/parse-receipt/route.ts` does not change.

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/integration/captures-db.test.ts, with the real query. "Internet", 42 €, every month.
it('marks the screenshot of a bill that the list already saved', …);      // entry and line 20 Jan, screenshot of 24 Jan: duplicado
it('knows the saved due date after the payment got another one', …);      // line 20 Jan, now from 22 Feb; screenshot of 22 Jan: duplicado
it('does not mark another amount, or a day near the next due date', …);   // 45 € on 24 Jan; 42 € on 15 Feb
it('finds an entry at midnight of the day before', …);                    // no link: entry 2027-01-19T00:00Z, screenshot of 20 Jan
// __tests__/integration/agent-db.test.ts
it('marks what an agent sends four days after the list', …);
// __tests__/lib/receipts-dedupe.test.ts
it('keeps one day for a photo, also for an entry of Recurrentes', …);     // without byDueDate no payment is read
```

- [ ] **Step 2: Run them, implement, run them again**

Run: `pnpm exec jest receipts-dedupe agent-save captures parse-receipt`, and `DB_TEST=1 node --env-file-if-exists=.env.local node_modules/jest/bin/jest.js captures-db agent-db`
Expected: FAIL for the new cases, then PASS for all.

- [ ] **Step 3: `pnpm check`, and commit**

```bash
git add lib/receipts/dedupe.ts lib/captures/process.ts lib/agent/save.ts __tests__
git commit -m "fix(receipts): find a payment that Recurrentes saved some days before its screenshot"
```

---

### Task 7: The form, its route and Todos

**Files:**

- Create: `components/recurring/rhythm-fields.tsx`, `payment-form-dialog.tsx` and `recurring-header.tsx`, `components/ui/pill.ts`, `app/recurring/all/page.tsx`
- Modify: `app/api/recurring/route.ts`, `app/recurring/page.tsx`, `components/recurring-records.tsx`, and in `components/recurring/`: `types.ts`, `utils.ts`, `use-recurring-records.ts`, `record-form.tsx`, `records-list.tsx`, `record-detail-panel.tsx`, `records-controls.tsx`, `summary-cards.tsx`
- Modify: `types/finance.ts:41-118` (`RecurringRecord` goes away), `components/analytics/kit.tsx:253` and the three files that import `pillClass`, `.dependency-cruiser.js:158`
- Delete: `lib/recurringActions.ts`, `app/api/recurring/generate/route.ts`, `components/recurring/constants.ts`, `__tests__/lib/recurring-actions.test.ts`, `__tests__/api/recurring/generate.test.ts`, and the case "Recurrentes leaves a line for each entry of the month" in `__tests__/integration/entry-changes-db.test.ts:447` (Task 9 has its own)
- Test: `__tests__/api/recurring/route.test.ts`, `__tests__/components/recurring/*.test.tsx`

**Interfaces:**

- Consumes: Task 1 (`rhythmDays`, `firstDates`, `dateProblem`, `comesOn`, `rhythmWords`, `nextDay`, `longDay`, `wholeOf`, `isShared`), Task 4 (`PaymentRecord`, the schemas, `createPayment`, `updatePayment`, `deletePayment`, `toRecord`).
- Produces:

```ts
// app/api/recurring/route.ts
// GET: PaymentRecord[]. POST and PUT: { id }, as today's fields but with `importe` and the rhythm. DELETE { id }.
// 400 { error } with the first reason of the schema. A Refusal of Task 4 is passed on with its status.

// components/recurring/payment-form-dialog.tsx
export function PaymentFormDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null: a new payment. */
  payment: PaymentRecord | null;
  /** After it is stored. The window is closed then. */
  onSaved: () => void;
}): React.JSX.Element;

// components/recurring/recurring-header.tsx
/** The title, the tabs Mes and Todos, and "Nuevo". */
export function RecurringHeader(props: {
  onNew: () => void;
}): React.JSX.Element;
```

Decisions for the form:

- The choices are "Cada mes", "2 veces al mes", "Cada año" and "Otro…". "Otro…" starts at 2 "semanas". An old payment without a date keeps its rhythm and has empty dates.
- Each date is one `DateField`: `first` is the first date, `shown` and the first `value` are `next_dates[i] ?? ''`. What is sent is `firstDates(fields, sameRhythm)`, and `sameRhythm` compares `every_n` and `unit`.
- "Vendrá el …" takes each field's first date from `firstDates`, and its days from the date in the field on. It shows the first three of all, none after "Termina", and for a plan with a total only `Math.ceil((plan_total - paid) / importe)`. It is empty while `dateProblem` says `missing` or `out-of-range`.

| Where                                                                                     | Text                                                                                                                                           |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Labels                                                                                    | "Se repite", "Próximo pago", "Y el otro", "Termina (opcional)"                                                                                 |
| Under a date on the last day of a short month, when it does not count from a 31st already | "Para el último día de cada mes, elige un día 31." Only for a rhythm in months, under a year                                                   |
| With `saved_until`                                                                        | "Guardado hasta el 20 ene 2027"                                                                                                                |
| Under "Importe", on the shared account                                                    | "Tu parte: 100,00 €"                                                                                                                           |
| Under "Contar pagos", and under "Activo"                                                  | "Numera cada pago y suma lo que llevas pagado", "Un pago pausado no viene en Mes"                                                              |
| Another name for a payment that counts                                                    | "Los pagos de antes de 2027 se cuentan por el nombre. Con otro nombre dejan de contar."                                                        |
| The question before a delete                                                              | "¿Eliminar "Gimnasio"? También desaparece de los meses anteriores, y sus registros se quedan. Si ya no viene, mejor páusalo o ponle un final." |

What the server refuses stands above the buttons (`role="alert"`), and the window stays open.

Decisions for Todos:

- The second line of a row: `rhythmWords`, "acaba el 7 feb 2027" (`last_date`), "tu parte 100,00 €" and the platform, with " · " between them. The amount is the whole payment. The side panel says the same.
- Under the amount stands the earliest of `next_dates` in the words of `nextDay`, or "Pausado", "Sin fecha" or "Terminado". "Por día" becomes "Por fecha" and sorts by this date. Payments without one come last, by name.
- The three cards add `year_total / 12`, by kind. The next charge is the earliest next date of an active payment that is no income.
- `/recurring/all?pago=<id>` selects this payment, and on a narrow screen it opens its window. Until Task 11 `/recurring` shows the same page.
- The tabs look and work like those of Análisis (`components/analytics/analytics-subnav.tsx`), without the part that sticks.
- Both pages hand over `today`, and `/recurring/all` also the id of `?pago=`.

- [ ] **Step 1: Write the failing tests for the route**

```ts
it.each([…])('%s refuses a visitor who is not signed in', …);          // all four, 401
it('takes the user from the session and never from the body', …);      // body with user_id 'other': createPayment gets 'user-1'
it('names the reason for a tag that is too long', …);                  // 400
it('passes on why a payment cannot be stored', …);                     // updatePayment answers { error, status: 422 }
it('answers 404 for a payment that is not there', …);
```

- [ ] **Step 2: Write the failing tests for the form,** in the new `payment-form-dialog.test.tsx`

```ts
it('asks for the date of a new payment', …);           // "Di cuándo es el próximo pago.", the cursor in "Próximo pago", nothing sent
it('says when it comes', …);                           // Cada año, 14/03/2027: "Vendrá el 14 mar 2027, el 14 mar 2028, el 14 mar 2029…"
it('leaves a payment on the 31st on the 31st', …);     // shows 2027-02-28 and "… el 31 mar 2027 …"; with another amount it sends ['2027-01-31']
it('says nothing while a year is typed', …);           // 0202-03-14: no line, no error in the console
it('asks for the other day of "2 veces al mes"', …);
it('sends 3 months for "Otro…"', …);                   // { every_n: 3, unit: 'month' }
it('shows the whole amount and the half', …);          // amount 100 on Joyntlanda: "200", "Tu parte: 100,00 €", sends importe 200
it('counts what is left of a plan', …);                // 1200, paid 1000, 100 each: "Vendrá el 7 ene 2027 y el 7 feb 2027."
it('warns about another name for a payment that counts', …);
it('shows what the server refuses and stays open', …);
```

- [ ] **Step 3: Write the failing tests for Todos,** in the new `recurring-records.test.tsx`. The other files of this folder follow the new form

```ts
it('says the rhythm and the next date of each payment', …); // "Cada mes, día 7 · acaba el 7 feb 2027", "Sin fecha", "Pausado", "Terminado"
it('sorts by the next date, without a date last', …);
it('works out the cards from the next 12 months', …);       // year_total 1200 and 420: 135,00 € a month
it('opens the payment of the address', …);                  // ?pago=r2
it('says what a delete takes away', …);
```

- [ ] **Step 4: Run them, implement, run them again**

Run: `pnpm exec jest recurring analytics` and `pnpm check`
Expected: FAIL, then PASS. `grep -rn "recurringActions\|frequencyLabel" app components lib __tests__` finds nothing.

- [ ] **Step 5: Commit**

```bash
git add -A app components lib types __tests__ .dependency-cruiser.js
git commit -F - <<'MESSAGE'
feat(recurring): say when each payment comes

A payment comes every month, twice a month, every year, or every N weeks or
months, from a date that the form asks for. The list shows the next one.

BREAKING CHANGE: "Generar movimientos" goes away, and the page Mes takes its
place. A payment on the shared account shows its whole amount, not the half.
MESSAGE
```

---

### Task 8: The rows and the sums of a month

**Files:**

- Create: `lib/recurring/sums.ts`, `lib/recurring/month.ts`, `lib/recurring/load-month.ts`, `app/api/recurring/month/route.ts` (GET)
- Modify: `types/recurring.ts`
- Test: `__tests__/lib/recurring/sums.test.ts`, `month.test.ts`, `__tests__/api/recurring/month.test.ts`, `__tests__/integration/recurring-month-db.test.ts`. The 30 payments of Task 1 move to `__tests__/lib/recurring/year-list.ts`, for both tests.

**Interfaces:**

- Consumes: Tasks 1, 3, 4 (`toRecord`, `PaymentRecord`) and 5.
- Produces:

```ts
// types/recurring.ts
export interface MonthRow {
  record_id: string;
  due_date: string;
  /** found: in Registros, without a link. saved: with a link. skipped: "este mes no". */
  state: 'open' | 'found' | 'saved' | 'skipped';
  /** From the entry when there is one, else from the payment. */
  name: string; accion: PaymentRecord['accion']; tipo: string; plataforma_pago: string; shared: boolean;
  /** The whole payment. In an open row: what the app proposes. */
  importe: number;
  /** Open, and its day is over. */
  late: boolean;
  /** With "Contar pagos": which payment it is, and what is left of the plan after it. */
  plan: { numero: number; left: number | null } | null;
  /** `was_there`: it was in Registros before "Guardar". */
  entry: { id: string; dia: string; was_there: boolean } | null;
  /** In an open row: the entry that "No es este" refused. */
  refused: { id: string; dia: string } | null;
}
export interface Month {
  /** 2027-01 */
  mes: string;
  begun: boolean;
  rows: MonthRow[];
  /** The month before, when something is open there. */
  before: { mes: string; missing: number; unconfirmed: number } | null;
  payments: PaymentRecord[];
}

// lib/recurring/sums.ts
export const rowKey = (row: Pick<MonthRow, 'record_id' | 'due_date'>): string;
/** In euros, the owner's part. `typed` holds what stands in the fields, by rowKey. NaN counts nothing. */
export function monthSums(rows: readonly MonthRow[], typed?: ReadonlyMap<string, number>):
  { ingresos: number; gastos: number; ahorro: number; inversion: number; libre: number };
export function shiftMonth(mes: string, months: number): string;
/** The month to open for what stands in the address. */
export function monthToShow(raw: unknown, today: string): string;

// lib/recurring/month.ts
export function buildMonth(input: {
  mes: string; today: string; payments: readonly Payment[];
  entries: readonly (EntryToMatch & { tipo: string })[];
  counted: ReadonlyMap<string, readonly CountedEntry[]>;
}): Omit<Month, 'payments'>;

// lib/recurring/load-month.ts
/** What a save needs besides the month itself. */
export async function readMonth(userId: string, mes: string, today: string, db?: Queryable):
  Promise<{ month: Month; payments: Payment[]; counted: Map<string, CountedEntry[]> }>;
```

The rules of `buildMonth`, tried on 1 January 2027 with the values below:

1. Work out all due dates from `FIRST_DAY` to the end of the month after `mes`, and cut to `mes` at the end. So an entry is never taken only because the payment it belongs to is not on screen.
2. First `matchEntries`, then the plans. `paid` is what `counted` holds plus the found entries that it misses, such as "ROBOT DE COCINA". The open due dates of a plan come from `planPayments(open, whole, plan_total - paid)`.
3. `plan.numero` of a row with an entry is the place of this entry in `paid`, by day. For an open row: the entries of `paid` before its day, plus the open rows before it, plus 1. `left` takes the same rows and itself from the total, and never goes under 0.
4. A line always gives a row, also of a paused payment or of one with another rhythm now.
5. `refused` is the nearest entry of `refused_entries` with `fitsDueDate`.
6. Sort by day, by name (`localeCompare` with `es`), then by id. `before` is null in January 2027, and when that month has not begun.
7. `monthSums` adds in half cents (`Math.round(stored * 200)`), so that it gives the same as Inicio.

`readMonth` reads the entries with a line in `mes` or the month before. It also reads the entries without a line from 21 November 2026 to 14 days after the last due date, when `foldSql('que')` is the name of a payment. Entries that wait in Capturas count like all others.

- [ ] **Step 1: Write the failing tests for `sums.ts`**

```ts
// Today is 2027-02-01.
it.each([
  [undefined, '2027-02'],
  ['abc', '2027-02'],
  ['2027-13', '2027-02'],
  [['2027-01'], '2027-02'],
  ['2026-12', '2027-01'],
  ['2027-01', '2027-01'],
  ['2032-02', '2032-02'],
  ['2032-03', '2027-02'],
  ['2021-01', '2027-02'],
])('opens %j as %s', (raw, mes) =>
  expect(monthToShow(raw, '2027-02-01')).toBe(mes),
);
expect(monthToShow(undefined, '2026-12-31')).toBe('2027-01');
```

- [ ] **Step 2: Write the failing tests for `month.ts`**

The list of the year, on 5 January 2027. Robot de cocina counts its payments: total 1200, ten entries of 2026 with 100 each. In Registros without a link: Alquiler 850 on 1 January, and Internet 42 on 4 January (due on the 3rd).

```ts
const january = month('2027-01');
expect(states(january)).toEqual({ open: 19, found: 2 });
expect(monthSums(january.rows)).toEqual({
  ingresos: 2200,
  gastos: 2184.88,
  ahorro: 15.12,
  inversion: 400,
  libre: -384.88,
});
expect(monthSums(january.rows, new Map([[rowKey(luz), 51.37]])).gastos).toBe(
  2188.25,
);
expect(monthSums(january.rows, new Map([[rowKey(luz), NaN]])).gastos).toBe(
  2136.88,
);
expect(lateRows(january)).toEqual([
  '2027-01-02 Fondo indexado',
  '2027-01-04 Cripto',
]);
expect(row(january, 'Internet').entry).toEqual({
  id: 'internet',
  dia: '2027-01-04',
  was_there: true,
});
expect(row(january, 'Súper compartido')).toMatchObject({
  importe: 200,
  shared: true,
});
expect(row(january, 'Robot de cocina').plan).toEqual({ numero: 11, left: 100 });
expect(row(month('2027-02'), 'Robot de cocina').plan).toEqual({
  numero: 12,
  left: 0,
});
expect(row(month('2027-03'), 'Robot de cocina')).toBeUndefined();
expect(month('2027-02')).toMatchObject({
  begun: false,
  before: { mes: '2027-01', missing: 19, unconfirmed: 2 },
});
```

| Case                                                                                         | Expected                                                              |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| "Este mes no" for Agua, 36 €                                                                 | `skipped`, and gastos 2148.88                                         |
| "Este mes no" for the robot in January                                                       | February is 11 with 100 left, March is 12 with 0 left, April has none |
| Its January is saved, and its February came by screenshot as "ROBOT DE COCINA" on 8 February | February is `found`, 12 with 0 left. March has none                   |
| Cripto (Inversión, 25) is saved, and the owner made its entry "Cripto extra", Gasto, 30      | The row says so, gastos 30, inversion 0                               |
| Películas is paused, with a line in January                                                  | The row of January stays, February has none                           |
| Cripto of 12 January refused the entry of 4 January. Another refused entry is deleted        | `open`, `refused` is `{ id, dia: '2027-01-04' }`                      |

- [ ] **Step 3: Write the failing tests for the route and the database**

```ts
// __tests__/api/recurring/month.test.ts
it('opens February at 00:30 on 1 February in Madrid', …); // system time 2027-01-31T23:30:00Z: mes '2027-02', begun true
it('refuses a visitor who is not signed in', …);          // 401
// __tests__/integration/recurring-month-db.test.ts
it('reads the month of one user', …);                     // another user has the same payment and the same entry
it('finds "CRÍPTO " for "Cripto"', …);
it('keeps a saved row when its entry got another day', …); // line 20 January, entry moved to 3 March: still in January
```

- [ ] **Step 4: Run them, implement, run them again**

Run: `pnpm exec jest __tests__/lib/recurring __tests__/api/recurring` and `DB_TEST=1 node --env-file-if-exists=.env.local node_modules/jest/bin/jest.js recurring-month-db`
Expected: FAIL, then PASS.

- [ ] **Step 5: `pnpm check`, and commit**

```bash
git add types/recurring.ts lib/recurring app/api/recurring/month __tests__
git commit -m "feat(recurring): work out what comes in a month and what is left"
```

---

### Task 9: Guardar, Deshacer and the actions of a row

**Files:**

- Create: `lib/recurring/save-month.ts`, `app/api/recurring/month/row/route.ts`
- Modify: `app/api/recurring/month/route.ts` (POST, DELETE), `types/recurring.ts`, `lib/recurring/request.ts`, `lib/entries/repo.ts:729-755` (`deleteEntriesByIds` gets a fourth parameter, `db?: Queryable`)
- Test: `__tests__/api/recurring/month.test.ts`, `__tests__/integration/recurring-month-db.test.ts`

**Interfaces:**

- Consumes: `readMonth` (Task 8), `proposedStored` (Task 5), `withCaptureLock`, `insertEntryRows`, `storedInstant`.
- Produces:

```ts
// types/recurring.ts. The zod schemas of the three requests are in lib/recurring/request.ts.
export interface SaveRequest {
  mes: string;
  /** The ticked rows. `seen` is what the app proposed, `importe` what stands in the field. */
  rows: {
    record_id: string;
    due_date: string;
    seen: number;
    importe: number;
  }[];
  /** The entries that were already there. */
  found: { record_id: string; due_date: string; entry_id: string }[];
}
export interface UndoRequest {
  entries: string[];
  found: string[];
}
export type RowRequest =
  | { action: 'skip' | 'unskip'; record_id: string; due_date: string }
  | { action: 'refuse' | 'accept'; record_id: string; entry_id: string };
export interface SavedMonth {
  saved: number;
  confirmed: number;
  /** Whole payments. */
  new_amounts: { name: string; importe: number }[];
  undo: UndoRequest;
}

// lib/recurring/save-month.ts
/** Null when the month is not what the owner saw. Then nothing is stored. */
export async function saveMonth(
  request: SaveRequest,
  userId: string,
  today: string,
): Promise<SavedMonth | null>;
export async function undoMonth(
  request: UndoRequest,
  userId: string,
): Promise<void>;
/** False when the payment, the due date or the entry is not there. */
export async function changeRow(
  request: RowRequest,
  userId: string,
): Promise<boolean>;
```

The routes: `POST /api/recurring/month` answers `SavedMonth`, or 409 "La lista ha cambiado. Revísala y guarda otra vez.", or 422 "Este mes todavía no se puede guardar." for a month that has not begun or is before 2027. `DELETE` takes `UndoRequest`. `PUT /api/recurring/month/row` takes `RowRequest`, and false is a 404.

`saveMonth`, all inside `withCaptureLock`:

1. `readMonth` with the `db` of the lock.
2. Each row of the request must be `open`, with `seen` as its `importe`. The `found` rows of the month must be exactly `request.found`. Otherwise the answer is null. An open row that the request does not name stays open.
3. `insertEntryRows` with `{ via: 'recurring' }`: `storedInstant(due_date, null)`, the name as Qué, `storedOf(importe, payment)`, `quien || 'Yo'`, and 'any' as an empty platform. An empty Nota or Comercio is null.
4. The lines, `found = false` for the new entries and `true` for the others. Insert them through the payment and the entry of this user. Throw when there are not as many as asked for.
5. The new amounts. For each payment look at its latest due date that has an entry. When this save linked it, and its amount is over 0 and not the proposed one (`sameStored`), then `amount = storedOf(wholeOf(cantidad, entry), payment)`. The proposed one is `seen` for a new entry, and `proposedStored` for a found one.

`undoMonth` deletes those of `entries` that have a line with `found = false`, and the lines with `found = true` of `found`, always through the payments of this user. A new amount stays. `changeRow` works inside the lock too:

- `skip` needs an open due date of this payment (`dueDates`).
- `unskip` deletes only a line without an entry.
- `refuse` adds the entry to `refused_entries` once, and deletes its line if there is one. `accept` takes it out again.

- [ ] **Step 1: Write the failing database tests**

```ts
it('stores the entries, their links and their lines in Historial', …); // 2 rows: fecha 2027-01-15T00:00:00Z, via 'recurring', platform '' for 'any'
it('stores half cents of a shared payment', …);                         // importe 12.51: cantidad 6.255
it('saves nothing the second time', …);                                 // null, and still 2 entries
it('saves once when two requests come at the same moment', async () => {
  const answers = await Promise.all([saveMonth(request, USER, TODAY), saveMonth(request, USER, TODAY)]);
  expect(answers.filter(Boolean)).toHaveLength(1);
  expect(await entriesOf(USER)).toHaveLength(2);
});
it('saves nothing when an agent was there first', …);                   // an entry for the same due date after the month was read: null
it('leaves nothing behind when a later step fails', …);                 // insertEntryRows wrapped: it stores its rows and then throws
it('takes a corrected amount for the next time', …);                    // Luz, seen 48, importe 51.37: amount 51.37, and new_amounts says so
it('keeps the amount when a later due date has its entry', …);          // February saved first, then January with 60
it('does not take the rest of a plan as the new amount', …);            // 250 in parts of 100: the third is 50, amount stays 100
it('takes the amount of an entry that was there', …);                   // found by its Comercio with 51.37: confirmed 1, amount 51.37
it('agrees with an entry of the old button', …);                        // shared, 100 stored: found, confirmed, no new amount
it('opens a payment again when its entry is deleted', …);               // deleteEntriesByIds: the row is open, with its amount
it('undoes a save, also when one of its entries is gone or changed', …);
it('deletes nothing else with Deshacer', …);                            // the id of an entry without a link, and of a found one: both stay
it('remembers "No es este" before and after a save', …);                // and 'accept' brings the entry back
it('skips a due date and takes it back', …);
it('refuses the payment and the entry of another user', …);             // saveMonth, undoMonth and changeRow
```

- [ ] **Step 2: Write the failing route tests:** 401 for each method, 400 for a body that cannot be read, 409 with its sentence, 422 for February on 5 January and for December 2026, and 200 for February with the system time `2027-01-31T23:30:00Z`.

- [ ] **Step 3: Run them, implement, run them again**

Run the two commands of Task 8, Step 4, and `pnpm exec jest entries-one-writer entries-repo`.
Expected: FAIL, then PASS.

- [ ] **Step 4: `pnpm check`, and commit**

```bash
git add types/recurring.ts lib/recurring lib/entries/repo.ts app/api/recurring/month __tests__
git commit -m "feat(recurring): save the payments of a month once, and undo it"
```

---

### Task 10: The payment follows its newest entry

**Files:**

- Create: `lib/recurring/follow.ts`
- Modify: `lib/entries/repo.ts:609-719` and `:796-815`
- Test: `__tests__/integration/recurring-month-db.test.ts`, `__tests__/lib/entries-repo.test.ts`

**Interfaces:**

- Consumes: `wholeOf`, `storedOf` (Task 1).
- Produces:

```ts
// lib/recurring/follow.ts. It does not import lib/entries/repo.ts, which imports it.
/** An entry as `changeEntry` has it, before and after a change. */
export interface ChangedEntry {
  id: string;
  accion: string;
  plataforma_pago: string;
  detalle1: string | null;
  cantidad: number;
}
/** Call it in the transaction of the change. */
export async function followEntry(
  before: ChangedEntry,
  after: ChangedEntry,
  userId: string,
  db: Queryable,
): Promise<void>;
```

Decisions:

- `changeEntry` ends with `SELECT old, new FROM pair` and gives back this pair, or null. `promoteCapture` answers `pair !== null`.
- `updateEntryById` runs in one transaction and then calls `followEntry`. It needs no lock.
- `followEntry` compares **whole** amounts. When `wholeOf` of both is the same, or the new one is 0, nothing happens. Otherwise the payment gets `storedOf(whole, payment)`, when the line of this entry is the latest one of the payment with an entry.

- [ ] **Step 1: Write the failing database tests**

```ts
it.each([
  ['a corrected amount', { cantidad: 51.37 }, 51.37],
  ['0 €', { cantidad: 0 }, 48],
  ['only another Nota', { detalle1: 'enero' }, 48],
])('the payment of 48 € after %s', …);
it('changes nothing for an older month', …);               // February has an entry too, January is corrected
it('takes the euros of an entry that waited with 0 €', …); // 0 to 43.20
it('does not show the double when an entry leaves the shared account', async () => {
  // Payment on Joyntlanda, 100 stored. Its entry becomes Tarjeta with 200.
  expect(await amountOf('Súper compartido')).toBe(100);
});
it('leaves both as they were when the payment cannot be stored', …); // followEntry wrapped: it throws, and the entry is unchanged
```

- [ ] **Step 2: Run them, implement, run them again**

Run: `DB_TEST=1 node --env-file-if-exists=.env.local node_modules/jest/bin/jest.js recurring-month-db entry-changes-db captures-db` and `pnpm exec jest entries-repo`
Expected: FAIL for the new cases, then PASS. The cases of `entries-repo.test.ts` that count the calls now see `BEGIN` and `COMMIT` too.

- [ ] **Step 3: `pnpm check`, and commit**

```bash
git add lib/recurring/follow.ts lib/entries/repo.ts __tests__
git commit -m "feat(recurring): keep a corrected amount for the next time"
```

---

### Task 11: Mes on the screen, and its keys

**Files:**

- Create: `components/recurring/month-view.tsx`, `month-rows.tsx`, `use-month.ts`
- Modify: `app/recurring/page.tsx`, `lib/entries/edit-link.ts:8-17`, `components/shortcuts/shortcuts-window.tsx:24-32` and `:83-91`
- Test: `__tests__/components/recurring/month-view.test.tsx`, `__tests__/lib/entries-edit-link.test.ts`, `__tests__/components/shortcuts/shortcuts-window.test.tsx`

**Interfaces:**

- Consumes: the routes and types of Tasks 8 and 9, `monthSums`, `rowKey`, `shiftMonth`, `monthToShow`, `RecurringHeader` and `PaymentFormDialog` (Task 7), `useListRows`, `useEntriesChanged`, `notifyEntriesChanged`, `UNDO_WINDOW_MS`, `euroInput`, `readEuros`.
- Produces:

```ts
// components/recurring/month-view.tsx
export function MonthView(props: {
  mes: string;
  /** The last month that opens: 60 months after the one of today. */
  last: string;
}): React.JSX.Element;

// lib/entries/edit-link.ts
// listAfterEdit('mes:2027-01') is '/recurring?mes=2027-01', only for /^mes:\d{4}-(0[1-9]|1[0-2])$/.
```

Decisions:

- The page works `mes` and `last` out on the server and is `force-dynamic`. The buttons `page-prev` and `page-next` ("Mes anterior", "Mes siguiente") are off at January 2027 and at `last`.
- All open rows are ticked at first, also those whose day has not come.
- **What the owner ticked and typed** is kept by `rowKey`, outside React, like the batch in `hooks/use-pending-delete.tsx`. So it is still there after a 409, after another month, and after the edit page of an entry. Otherwise a typed 51,37 € turns back into 48,00 €, and nobody notices. A save and an action in a row clear what was kept for their rows.
- **One way to load again:** Guardar, an action in a row, the form and Deshacer call `notifyEntriesChanged()`, and the page listens with `useEntriesChanged`. So an entry from "Nuevo registro" counts too, and a Deshacer that is pressed in Registros corrects that list. Until the new rows are there, the old ones stay with `aria-busy="true"`.
- Guardar: the first ticked amount that is 0 or cannot be read gets the cursor, and nothing is sent. The button is off while a request runs.
- Deshacer as in `hooks/use-pending-delete.tsx:120-157`: for `UNDO_WINDOW_MS`, also from another page. Only the last save can be undone.
- No `<form>` around the rows. The order in a row is tick box, name, amount, small action. The names and the small actions are plain buttons with `tabIndex={0}`: without it Safari skips them with Tab.
- Each row of both groups is a `data-shortcut-row`, and "Guardar" or "Confirmar" is `data-shortcut="save"`. The name is a button with `data-shortcut="edit"`. In an open or a skipped row it opens the form of the payment. In a found or a saved row it goes to the entry, with `editHref(entry.id, 'mes:2027-01')`. No row has a `delete` or a `duplicate` mark.
- `Espacio` on a name ticks an open row, and does nothing in another one. Stop the key on keydown and on keyup, because Firefox presses the button on keyup.
- `↓` and `↑` in an amount go to the amount of the next or the previous open row, and mark its text.
- A month that has not begun has no tick boxes, no fields, no small actions and no button.
- The look is the one of Capturas (`components/captures/capture-list.tsx:132-175`). An income has a "+" before its field, not in it. The sums are whole euros, each rounded on its own, in red under zero, and never "-0 €". From 768 px on they stand beside each other, and on a phone below each other.

| Where                            | Text                                                                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sums                             | "Ingresos", "− Gastos", "= Ahorro", "− Inversión", "= Libre", and "Solo tus pagos recurrentes"                                                                                       |
| Groups                           | "Por guardar" (in a month to come "Previstos") and "Guardados", with "19 pagos" or "1 pago". "Guardados" also shows the skipped rows, without ✓, and does not count them             |
| Labels                           | "Marcar todos", "Guardar Cripto, 4 de enero", "Importe de Cripto, 4 de enero"                                                                                                        |
| Open row, under the name         | "Falta" in red, the platform, "tu parte 100,00 €", and "Pago 11 · quedarán 100,00 €" (it follows the field), "Pago 12, el último" or "Pago 39"                                       |
| Open row without a tick          | "Se queda pendiente · Este mes no"                                                                                                                                                   |
| Open row with a refused entry    | "No es el del 4 ene · Sí es este"                                                                                                                                                    |
| The entry was there              | "Ya estaba en Registros, del 4 ene · No es este", before and after Guardar                                                                                                           |
| Skipped row                      | "Este mes no · Sí viene"                                                                                                                                                             |
| End of "Por guardar"             | "Entran 2.200,00 € y salen 1.656,88 €", "Guardar 18 pagos". "Salen" adds expenses and investments, as the owner's part                                                               |
| The same with no tick            | "2 pagos ya estaban en Registros", "Confirmar 2 pagos". Without these entries there is no button                                                                                     |
| Message after it                 | "18 pagos guardados en enero" or "2 pagos confirmados en enero". Below it "Importe nuevo para la próxima vez: Luz 51,37 €"                                                           |
| No row is open or only found     | "Todo guardado en enero."                                                                                                                                                            |
| A month to come                  | "Lo que vendrá en febrero. Podrás guardarlo desde el 1 de febrero."                                                                                                                  |
| At the top, for the month before | "En enero faltan 2 pagos", or "En enero quedan 2 pagos por confirmar". It opens that month                                                                                           |
| At the top, without a date       | "Sin fecha, y en ninguna suma:" and the names of the active payments, as buttons that open the form                                                                                  |
| No row, and no payment at all    | "No hay pagos en febrero.", and "Todavía no hay pagos recurrentes. Crea uno con «Nuevo», o abre un registro y pulsa «Se repite»."                                                    |
| Errors                           | "Escribe un importe mayor que 0.", `INVALID_AMOUNT`, "No se ha podido cargar el mes." with "Reintentar", "No se ha podido guardar. Inténtalo otra vez.", "No se ha podido deshacer." |

- [ ] **Step 1: Write the failing tests for the way back and the window of the keys**

```ts
expect(listAfterEdit(volverOf(editHref('e1', 'mes:2027-01')))).toBe(
  '/recurring?mes=2027-01',
);
// 'mes:2027-13', 'mes:2027-01&x=1' and 'mes://example.com' join the list that never leaves the records.
// Keys: "Página o mes anterior y siguiente"; the new line "Marcar (en Recurrentes)" with "Espacio";
// "Deshacer" instead of "Deshacer un borrado".
```

- [ ] **Step 2: Write the failing tests for the page.** January as in Task 8, with `fetch` mocked.

```ts
it('shows the five sums in whole euros', …);           // "2.200 €", "2.185 €", "15 €", "400 €", "-385 €"; with 51,37 typed for Luz, Libre is "-388 €"
it('saves the ticked rows', …);                        // without Agua: "salen 1.656,88 €", "Guardar 18 pagos"; sends 18 rows with seen and importe, and 2 found
it('stops at an amount of 0, or one that cannot be read', …); // the cursor is in it, and nothing is sent
it('sends one request for two quick presses', …);
it('keeps ticks and amounts when the list has changed', …);   // 409: its sentence, Agua still without a tick, Luz still 51,37
it('keeps them after another page', …);                // unmount, render again
it('confirms what is there already', …);               // no tick: "Confirmar 2 pagos" sends no rows
it('names a new amount, and takes the save back', …);  // Deshacer sends what the save answered, also after the page is gone
it('works with the keys alone', …);                    // ↓ marks the first name; Espacio unticks it and opens nothing; Tab is in its amount; ↓ in the next one
it('opens the payment of an open row, and the entry of a saved one', …); // the form; /edit/e1?volver=mes%3A2027-01
it.each(['Este mes no', 'Sí viene', 'No es este', 'Sí es este'])('sends %s', …);
it('only shows a month that has not begun', …);        // no tick box, no field, no "Guardar"
it('names the payments without a date, and what is open in the month before', …);
```

- [ ] **Step 3: Run them, implement, run them again**

Run: `pnpm exec jest recurring entries-edit-link shortcuts` and `pnpm check`
Expected: FAIL, then PASS.

- [ ] **Step 4: Commit**

```bash
git add app/recurring components lib/entries/edit-link.ts __tests__
git commit -m "feat(recurring): open a month, correct it and save it in one press"
```

---

### Task 12: "Se repite" in the window of an entry

**Files:**

- Modify: `components/records/record-detail-sheet.tsx:52-64`, `:130-185` and `:220-249`, `components/finance-table.tsx:370-378`
- Modify: `components/recurring/payment-form-dialog.tsx`, `record-form.tsx` and `rhythm-fields.tsx`
- Modify: `types/finance.ts:4-28`, `lib/entries/payments.ts`, `lib/entries/repo.ts:294-303`
- Test: `__tests__/components/records/record-detail-sheet.test.tsx`, `__tests__/components/finance-table.test.tsx`, `__tests__/components/recurring/payment-form-dialog.test.tsx`, `__tests__/integration/recurring-payments-db.test.ts`

**Interfaces:**

- Consumes: `createPayment` with `entry_id` (Task 4), `PaymentFormDialog` and `/recurring/all?pago=<id>` (Task 7), `rhythmDays`, `firstDates`, `rhythmWords`, `wholeOf` (Task 1).
- Produces:

```ts
// types/finance.ts, in Entry
/** The payment of Recurrentes that it belongs to. `texto`: "Cada año, 14 mar". */
recurrente?: { id: string; texto: string } | null;

// lib/entries/payments.ts
/** `entries` with `recurrente` on each. When the query fails it is null on all, as with the count. */
export async function withRecurring<T extends { id: string }>(entries: readonly T[], userId: string, db?: Queryable):
  Promise<(T & { recurrente: { id: string; texto: string } | null })[]>;

// components/records/record-detail-sheet.tsx, a new prop
onRepeat: (entry: Entry) => void;

// components/recurring/payment-form-dialog.tsx, two new props
/** "Se repite": a new payment, filled in from this entry and linked to it. */
fromEntry?: Entry;
onCloseAutoFocus?: (event: Event) => void;
```

Decisions:

- The buttons are "Editar", "Duplicar", "Se repite" and "Eliminar" (`grid-cols-4`). "Se repite" has no key. An entry with `recurrente` has the other three, and a line "Pago recurrente" with "Cada año, 14 mar". The line is a `GoLink` to `/recurring/all?pago=<id>` and closes the window.
- The form takes all fields of the entry, with `wholeOf(cantidad, entry)` as "Importe", and starts at "Cada mes".
- **"Próximo pago"** shows the first day of the rhythm that is after the day of the entry and not before `FIRST_DAY`. Until the owner touches it, another rhythm works it out again. Its `first` is the day of the entry, and `firstDates` gets `true`: so an untouched field sends 14 March 2026. "Y el otro" starts empty.
- **The same name twice:** the form reads `GET /api/recurring`. When a payment has the same name (`foldText`) and kind, it says "Ya hay un pago que se llama «Seguro coche»." with a link to it. The owner can still save.
- **Back on the same row:** `FinanceTable` keeps the element that had the focus when the window of the entry opened, and gives it the focus in `onCloseAutoFocus`. That window is gone by then, so nothing else knows the row. After a save the list loads again.

- [ ] **Step 1: Write the failing tests**

```ts
// record-detail-sheet.test.tsx
it('offers "Se repite"', …);                          // four buttons, and the press hands over the entry
it('names the payment instead when there is one', …); // three buttons, "Cada año, 14 mar" goes to /recurring/all?pago=r1
// payment-form-dialog.test.tsx: "Seguro coche", 420 €, of 14 March 2026
it('fills in the payment from the entry', …);         // Cada mes: 2027-01-14. Cada año: 2027-03-14, sends first_dates ['2026-03-14'] and entry_id
it('sends another day when it was typed', …);         // 2027-03-20: first_dates ['2027-03-20'], and entry_id
it('takes the whole amount of a shared entry', …);    // 100 stored on Joyntlanda: "200"
it('says that the name is there already, and still saves', …); // "SEGURO COCHE" in Recurrentes
// finance-table.test.tsx
it('is back on the row after the form', …);           // after Guardar, and after Esc
// recurring-payments-db.test.ts
it('names the payment of each entry, and none for its copy', …); // the copy of "Duplicar": null
```

- [ ] **Step 2: Run them, implement, run them again**

Run: `pnpm exec jest records finance-table recurring`, and `DB_TEST=1 node --env-file-if-exists=.env.local node_modules/jest/bin/jest.js recurring-payments-db entry-fields-db`
Expected: FAIL, then PASS.

- [ ] **Step 3: `pnpm check`, and commit**

```bash
git add components types/finance.ts lib/entries __tests__
git commit -m "feat(records): put a payment on the list from its entry"
```

---

### Task 13: Documents

**Files:**

- Create: `docs/recurring-payments.md`
- Modify: `AGENTS.md:42` and `:59-75`, `README.md:31`, `docs/entry-fields.md:47`, `:53-75` and `:159`, `docs/screenshot-capture.md:85` and `:170-178`, `docs/agent-api.md:111`, `docs/superpowers/specs/2026-12-24-keyboard-shortcuts-design.md:60-70` and `:219`, `config/whats-new.ts`

- [ ] **Step 1: Write `docs/recurring-payments.md`,** about 100 lines in the plain English of the other documents, with invented payments only. In this order: the four words; when a payment comes, with the 31st as the example; which entry belongs to a due date, with the signs and two examples; the amount, the half of a shared payment and the end of a plan; what Guardar checks before it saves; where the code is.

- [ ] **Step 2: Correct the others**

| File                                              | What it must say now                                                                                                                            |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`                                       | Recurrentes: `/recurring`, `/recurring/all`; `components/recurring/`, `lib/recurring/`. And in the list of documents the new one                |
| `README.md`                                       | A point of its own: what comes in, goes out and is left each month for sure, saved with one press. "Recurring bills and salary" goes away       |
| `docs/entry-fields.md`                            | An entry with a link counts only for its payment, and one without by its name. A refused one does not count. A counted payment has its own name |
| `docs/screenshot-capture.md`, `docs/agent-api.md` | An entry of Recurrentes also fits on the days that are right for its due date. A photo keeps its one day                                        |
| The design of the keys                            | `Espacio`, and the month for `⇧←` `⇧→` and "Mes". The line about "Fecha de generación" goes away                                                |

- [ ] **Step 3: Tell it in Novedades,** at the top of `config/whats-new.ts`. A test refuses a day after today, so `date` is the day of writing. Correct it on the day of the merge.

```ts
{
  date: '2027-01-03',
  title: 'Recurrentes, mes a mes',
  href: '/recurring',
  added: [
    'Recurrentes te enseña qué entra, qué sale y qué queda este mes. Lo corriges y lo guardas de una vez.',
    'Cada pago dice cuándo viene: cada mes, dos veces al mes, cada año o cada tantas semanas.',
    'Abre un registro y pulsa «Se repite» para ponerlo en Recurrentes.',
  ],
  improved: ['Un pago compartido enseña su importe entero y tu parte.'],
  fixed: ['Lo que ya estaba en Registros no se guarda dos veces.'],
},
```

- [ ] **Step 4: Run** `pnpm exec jest whats-new`, `pnpm check` and `pnpm knip`. Expected: PASS, and no export without a user. Then commit, and run `node scripts/ci/whats-new.mjs origin/main HEAD`.

```bash
git add AGENTS.md README.md docs
git commit -m "docs(recurring): say when a payment comes and which entry belongs to it"
git add config/whats-new.ts
git commit -m "docs(shell): tell what is new in Recurrentes"
```

---

### Task 14: In the browser

**Files:**

- Modify: `e2e/recurring.spec.ts` (`generationMonth`, `deleteEntriesInRange` and the test of "Generar registros" go away)

Decisions:

- Everything happens in `/recurring?mes=2027-01`. Each test makes its own payment with `uniqueName` and `POST /api/recurring`, takes the tick off "Marcar todos", and ticks only its own row. The clean-up deletes this payment and the entries with its name.
- No test may depend on today. February can have begun or not.
- One worker, as in CI. Two browsers at the same time share the test user, and one of them gets "La lista ha cambiado" because of the other.

- [ ] **Step 1: Write the tests**

```ts
test('makes a payment in the form', …);              // "Cada año", 14/03/2027; its row in Todos says "Cada año, 14 mar"
test('saves a month with the keys alone', …);        // ↓ to its row, Espacio, Control+Enter: one entry, of 2027-01-15
test('proposes a corrected amount in February', …);  // 48,00 becomes 51,37
test('finds what is in Registros already', …);       // "Ya estaba en Registros", "No es este", "Sí es este", and no second entry
test('takes a save back', …);                        // Deshacer: the row is open again, and the entry is gone
test('puts an entry on the list and comes back', …); // "Se repite", "Cada año", Guardar: the focus is on the same row, and the entry says "Pago recurrente"
test('fits on a phone', …);                          // 390 px: the sums stand below each other, and nothing scrolls sideways
```

- [ ] **Step 2: Run them as CI does:** `pnpm reset:test`, `pnpm build` with `VERCEL_ENV=preview`, then `CI=1 pnpm exec playwright test recurring --project=chromium --project=firefox`. WebKit cannot click on this Mac; CI runs it.
      Expected: PASS in both.

- [ ] **Step 3: Look at it** in the local app, at 390 and at 1280 px and with the keys alone: Mes, Todos, the form, and the window of an entry. Compare Mes with the picture in design 4. Then save January: in Inicio, the income and the expenses of January go up by what was saved.

- [ ] **Step 4: Commit** `test(recurring): save a month in the browser`

---

## Done

- [ ] `pnpm check`, `pnpm knip`, `pnpm test`, `pnpm test:ci`, `pnpm test:db`, `pnpm test:change` and `pnpm build` pass.
- [ ] `scripts/ci/try-new-files.sh origin/main` passes: the version that is live works on the new structure.
- [ ] All browser tests pass in Chromium and Firefox, run as in Task 14.
- [ ] `git diff origin/main` holds no real name, shop or amount, no address of the app and no block of `next dev`.
- [ ] One draft pull request, `feat(recurring): say what comes each month and save it in one press`. Its description names the calculations that change (the amount of a shared payment, "Contar pagos", the cards) and the database change (new columns and a new table, nothing goes away).

**After the merge,** which only the owner can start:

1. An agent gives the link of the run that waits, and stops. The owner reads the page and approves the database change.
2. The owner opens Mes in January. What the button of before saved is found there, and "Confirmar" stores the links.
3. The owner gives a date to each yearly and weekly payment. Mes names them at the top.
4. The owner looks at each payment on the shared account. One that held the whole amount now shows the double.
5. The owner fills the list with "Se repite".
6. Some days later comes the small pull request that removes `frequency`, `dia` and the trigger. Its file stops while a payment has no date. Then comes the plan for part 2.
