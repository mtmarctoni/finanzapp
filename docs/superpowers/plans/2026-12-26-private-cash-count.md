# Caja Débil: Private Amounts and a Count by Bill. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task, in this order. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The page opens without one amount on screen, movements are picked as bills, and every count is kept and says if the cash matched.

**Architecture:** The table gets four columns for bills and the row kind `count`. One pure function, `replay`, goes through all rows and gives the cash now, what was left after each row, and the difference of each count. The server uses it for its answers and for its one refusal. The page is one client component: it loads that answer once, holds whether the amounts are shown, and gives the rows to the history and to the forms.

**Tech Stack:** Next.js 16 route handlers, React 19, TypeScript, Tailwind 4, Radix, react-hook-form, zod 4, `@vercel/postgres`, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-26-private-cash-count-design.md`. Read it first. This plan does not repeat its reasons.

## Global Constraints

- The repository is public. Only invented amounts and notes in code, tests, docs and commits.
- pnpm, and no new dependency.
- Texts on screen are Spanish, exactly as quoted here. Code, docs and commits are English. No emojis.
- The visible name is "Caja débil", and sentences say "la caja". After Task 8, "caja fuerte" is nowhere in `app`, `components`, `config` and `lib`. The table, the API addresses and the code keep the word `safebox`.
- Bills are 500, 200, 100 and 50 €, always in this order, 0 to 999 of each. The order comes from `BILL_VALUES`, never from the keys of an object.
- Amounts hide after 60 seconds without use. A count is due after 30 days.
- Lists of rows are newest first. Only `replay` takes them in, and `countsOn` gives them back, oldest first.
- A function that needs a day gets `now` and the time zone from its caller. In a component they are `new Date()` and `formTimeZone()`. CI runs in UTC, so a component test builds its dates from local parts.
- `components/` and `lib/safebox-data.ts` import only the files of `lib/` that `.dependency-cruiser.js` lists. `app/api` imports neither `components/` nor `lib/safebox-data.ts`. `types/` imports nothing. Export only what another file or a test uses: `pnpm knip` refuses the rest.
- Every commit passes `pnpm check` and the Jest files of its task. So the old types in `types/finance.ts` stay until Task 8. Between Task 3 and Task 8 the page on screen does not work, because it still asks for the old answers.
- Commits follow `AGENTS.md`: conventional, scope mandatory, no `--no-verify`. `next dev` adds a block to the end of `AGENTS.md`: leave it out of every commit.
- Only the local database and the test user of `docs/local-database.md`. The change of the production database needs the owner's own yes, and so does the merge.

## Review Focus

1. The connection drops while a count is compared or saved. The typed bills stay, the window says what failed, and pressing again saves one row. Tests in Task 8.
2. The window is closed with Esc or the X after "Cuadra. Recuento guardado." The page behind it already shows the new count. Test in Task 8.
3. The computer sleeps with the amounts on screen, and a timer stands still meanwhile. They are gone at the first move of the pointer. Test in Task 5.
4. Another device saved something after this page was loaded. Comparar compares with the data of now. A withdrawal that is refused keeps the typed bills and shows the reason. Tests in Task 8.
5. Around midnight: a count at 00:30 in Madrid belongs to that day although UTC still has the day before, and "hoy" and "ayer" follow the day of the device. Tests in Task 6.

## File Structure

| File                                                               | What it is responsible for                                             |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `lib/safebox/bills.ts` (new)                                       | The four values, their sum, adding and taking off                      |
| `lib/safebox/replay.ts` (new, takes the place of `balance.ts`)     | What should be there, the difference of each count, what is short      |
| `lib/safebox/{validation,movements}.ts`, `lib/safeboxActions.ts`   | What a request may hold. The queries                                   |
| `app/cash/` (moved from `app/safebox/`)                            | The page and its loading picture                                       |
| `components/safebox/use-reveal.ts` (new)                           | Shown or hidden, and everything that hides                             |
| `components/safebox/words.ts` (new)                                | The sentences about bills, differences and counts                      |
| `components/safebox/movement-date.ts` (new)                        | Before or after a count, and the instant that is stored                |
| `components/safebox/bills-input.tsx` (new)                         | Four numbers with minus, plus and a total                              |
| `components/safebox/safebox-view.tsx`, `concealed.tsx` (new)       | The whole page: loads, shows, hides. The dots                          |
| `components/safebox/safebox-{overview,history}.tsx`                | The card and the tiles, the rows. They get their data and load nothing |
| `components/safebox/safebox-{form-sheet,movement-form,count-form}` | The window and its two forms                                           |

---

### Task 1: The table knows bills and counts

**Files:**

- Create: `db/migrations/20261226_add_safebox_bills.sql`
- Modify: `scripts/db/expected-schema.ts`, `scripts/reset-test-user-data.ts`
- Test: `__tests__/scripts/db-expected-schema.test.ts`, unchanged: it reads every migration

- [ ] **Step 1: Write the migration.** It was tried on 2026-12-26 on a local database: it takes rows of the version before, before and after it runs, and it can run twice.

```sql
-- How many bills of 500, 200, 100 and 50 euros a movement moves, and a new
-- kind of row, the count: the bills that were there at that moment. The cash
-- now is the last count, plus what went in after it, minus what went out.
--
-- Older rows keep their amount and their note, and have no bills. The version
-- of the app that is live while this runs still writes such rows.

ALTER TABLE safebox_movements
  ADD COLUMN IF NOT EXISTS bills_500 INTEGER,
  ADD COLUMN IF NOT EXISTS bills_200 INTEGER,
  ADD COLUMN IF NOT EXISTS bills_100 INTEGER,
  ADD COLUMN IF NOT EXISTS bills_50 INTEGER;

ALTER TABLE safebox_movements
  DROP CONSTRAINT IF EXISTS safebox_movements_type_check,
  DROP CONSTRAINT IF EXISTS safebox_movements_amount_check,
  DROP CONSTRAINT IF EXISTS safebox_movements_bills_check;

ALTER TABLE safebox_movements
  ADD CONSTRAINT safebox_movements_type_check
    CHECK (movement_type IN
      ('opening', 'deposit', 'withdrawal', 'adjustment', 'count')),
  -- A count of an empty box is 0.
  ADD CONSTRAINT safebox_movements_amount_check
    CHECK (
      CASE movement_type
        WHEN 'adjustment' THEN amount <> 0
        WHEN 'count' THEN amount >= 0
        ELSE amount > 0
      END
    ),
  -- All four or none, and then the amount is their sum.
  ADD CONSTRAINT safebox_movements_bills_check
    CHECK (
      CASE num_nonnulls(bills_500, bills_200, bills_100, bills_50)
        WHEN 0 THEN movement_type <> 'count'
        WHEN 4 THEN
          LEAST(bills_500, bills_200, bills_100, bills_50) >= 0
          AND amount = 500 * bills_500 + 200 * bills_200
            + 100 * bills_100 + 50 * bills_50
        ELSE FALSE
      END
    );
```

- [ ] **Step 2: Run** `pnpm exec jest db-expected-schema`. Expected: FAIL, the new file has no entry.
- [ ] **Step 3: Add the entry,** and run again. Expected: PASS.

```ts
'20261226_add_safebox_bills.sql': {
  columns: {
    safebox_movements: ['bills_500', 'bills_200', 'bills_100', 'bills_50'],
  },
  constraints: ['safebox_movements.safebox_movements_bills_check'],
},
```

- [ ] **Step 4:** `scripts/reset-test-user-data.ts` also deletes the test user's rows of `safebox_movements`, next to `finance_entries`.
- [ ] **Step 5: Run** `pnpm db:migrate`, `pnpm db:status` and `pnpm reset:test`. Expected: 11 applied, none pending, nothing missing.
- [ ] **Step 6: Commit** `feat(db): store the bills of a cash movement, and counts`

---

### Task 2: What should be there

**Files:**

- Create: `lib/safebox/bills.ts`, `lib/safebox/replay.ts`
- Modify: `types/finance.ts` (new types beside the old ones), `.dependency-cruiser.js` (both files on the list of pure helpers)
- Test: `__tests__/safebox/replay.test.ts`

**Interfaces:**

- Produces:

```ts
// types/finance.ts
/** How many bills of each value. */
export type Bills = Record<500 | 200 | 100 | 50, number>;
/** Counted minus expected. `bills` is null when only the amount was known before. */
export type SafeboxDifference = { amount: number; bills: Bills | null };
export type SafeboxRow = {
  id: string;
  movementType: 'opening' | 'deposit' | 'withdrawal' | 'adjustment' | 'count';
  amount: number;
  /** Null in a row from before the app knew bills. */
  bills: Bills | null;
  note: string | null;
  movementDate: string;
  createdAt: string;
  /** The cash right after this row. */
  balanceAfter: number;
  /** Only of a count. Null when it is the first row of all. */
  difference: SafeboxDifference | null;
};
/** The cash now, and every row, newest first. */
export type SafeboxState = {
  amount: number;
  bills: Bills | null;
  rows: SafeboxRow[];
};
/** What the app writes. Without a date it is now, by the clock of the server. */
export type NewSafeboxMovement = {
  movementType: 'deposit' | 'withdrawal' | 'count';
  bills: Bills;
  note?: string | null;
  movementDate?: string;
};

// lib/safebox/bills.ts
export const BILL_VALUES = [500, 200, 100, 50] as const;
export type BillValue = (typeof BILL_VALUES)[number];
export const NO_BILLS: Bills;
export const MAX_BILLS = 999;
export function billsTotal(bills: Bills): number;
/** a + sign × b, value by value. */
export function addBills(a: Bills, b: Bills, sign: 1 | -1): Bills;

// lib/safebox/replay.ts
type Cash = { amount: number; bills: Bills | null };
export type StoredRow = Omit<SafeboxRow, 'balanceAfter' | 'difference'>;
/** Takes the rows oldest first. */
export function replay(rows: StoredRow[]): SafeboxState;
/** Null when nothing was written down before, so there is nothing to compare with. */
export function differenceFrom(
  expected: Cash | null,
  counted: Bills,
): SafeboxDifference | null;
export function isMatch(difference: SafeboxDifference): boolean;
/** `start`: the first count with bills. It never says that it did not match. */
export function countResult(row: SafeboxRow): 'start' | 'match' | 'differs';
/** What the cash has less than zero of: a value, 'total' for the amount alone, or null. */
export function shortOf(cash: Cash): BillValue | 'total' | null;
```

Decisions: `replay` adds in whole cents. The bills are unknown (`null`) until the first count, and a row without bills after it makes them unknown again.

- [ ] **Step 1: Write the failing tests.** `count`, `deposit` and `withdrawal` are small helpers that make a `StoredRow` of a day in December 2026 and some bills.

```ts
/** Start 700, in 200, out 100: 800 should be there. Counted: 750. */
const BOX = [
  count('03', { 200: 2, 100: 1, 50: 4 }),
  deposit('10', { 200: 1 }),
  withdrawal('18', { 50: 2 }),
  count('26', { 200: 3, 100: 1, 50: 1 }),
];
const results = (rows: SafeboxRow[]) =>
  rows.filter((r) => r.movementType === 'count').map(countResult);

it('goes on from the last count and names the missing bill', () => {
  const { amount, bills, rows } = replay(BOX);
  expect({ amount, bills }).toEqual({
    amount: 750,
    bills: { 500: 0, 200: 3, 100: 1, 50: 1 },
  });
  expect(rows.map((r) => r.balanceAfter)).toEqual([750, 800, 900, 700]);
  expect(rows[0].difference).toEqual({
    amount: -50,
    bills: { 500: 0, 200: 0, 100: 0, 50: -1 },
  });
  expect(results(rows)).toEqual(['differs', 'start']);
});

it('a withdrawal remembered later explains the difference and leaves the cash alone', () => {
  const { amount, rows } = replay(BOX.toSpliced(3, 0, withdrawal('20', { 50: 1 })));
  expect(amount).toBe(750);
  expect(rows.map((r) => r.balanceAfter)).toEqual([750, 750, 800, 900, 700]);
  expect(results(rows)).toEqual(['match', 'start']);
});

it('with a day that is too early, an older count shows it', () => {
  const rows = [
    count('03', { 50: 4 }),
    withdrawal('14', { 50: 1 }), // remembered later: it was on the 20th
    count('15', { 50: 4 }),
    count('26', { 50: 3 }),
  ];
  expect(results(replay(rows).rows)).toEqual(['differs', 'differs', 'start']);
  expect(replay(rows).amount).toBe(150);
});

it('reads old rows by their amount, to the cent', () => {
  // opening 830.50, withdrawal 30.25, adjustment -0.25, all with bills: null
  expect(replay(OLD)).toMatchObject({ amount: 800, bills: null });
});

it('starts at the first count with bills, whatever the old total was', () => {
  const { rows } = replay([...OLD, count('26', { 500: 1, 200: 1, 50: 1 })]);
  expect(rows[0].difference).toEqual({ amount: -50, bills: null });
  expect(results(rows)).toEqual(['start']);
});

it('has nothing to compare the first row of all with', …); // difference null, 'start'
it('says what is short', () => {
  expect(shortOf({ amount: 100, bills: { ...NO_BILLS, 200: 1, 50: -2 } })).toBe(50);
  expect(shortOf({ amount: -1, bills: null })).toBe('total');
  expect(shortOf({ amount: 0, bills: NO_BILLS })).toBeNull();
});
```

- [ ] **Step 2: Run** `pnpm exec jest replay`. Expected: FAIL, `Cannot find module`.
- [ ] **Step 3: Implement, and run again.** Expected: PASS, and `pnpm depcruise` too.
- [ ] **Step 4: Commit** `feat(safebox): work out the cash from the last count`

---

### Task 3: The server

**Files:**

- Modify: `lib/safebox/validation.ts`, `lib/safebox/movements.ts`, `lib/safeboxActions.ts`, `app/api/safebox/route.ts`, `app/api/safebox/movements/route.ts` (its `GET` goes), `app/api/safebox/movements/[id]/route.ts`
- Delete: `lib/safebox/balance.ts`, `__tests__/safebox/balance.test.ts`
- Test: rewrite `__tests__/safebox/validation.test.ts` and `__tests__/api/safebox-movements.test.ts`; create `__tests__/integration/safebox-db.test.ts`

**Interfaces:**

- Consumes: Task 2
- Produces:

```ts
// lib/safebox/movements.ts
export async function readSafebox(userId: string): Promise<SafeboxState>;
export type InsertMovementResult =
  | { ok: true; id: string }
  | { ok: false; short: BillValue | 'total' };
export async function insertMovement(
  input: NewSafeboxMovement,
  userId: string,
): Promise<InsertMovementResult>;
export type DeleteMovementResult = 'deleted' | 'not-found' | 'not-enough';
export async function deleteMovement(
  id: string,
  userId: string,
): Promise<DeleteMovementResult>;

// lib/safeboxActions.ts: getSafebox(session), createSafeboxMovement(input, session)
// and deleteSafeboxMovement(id, session). Without revalidatePath: the page has no server data.
```

| Request                             | Answer                                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------- |
| `GET /api/safebox`                  | 200, a `SafeboxState`                                                        |
| `POST /api/safebox/movements`       | 201 `{ id }`; 400 as today; 409 `{ error, reason: 'not-enough' }`            |
| `DELETE /api/safebox/movements/:id` | 200 `{ deleted: true }`; 404 as today; 409 `{ error, reason: 'not-enough' }` |

Decisions:

- `CreateSafeboxMovementSchema` takes `deposit`, `withdrawal` and `count`. `bills` holds all four values, whole numbers from 0 to `MAX_BILLS`, and at least one bill unless it is a count. `note` is as today, but never needed. `movementDate` may be missing. When it is there it is not later than now, and a count must not have one.
- `insertMovement` and `deleteMovement` are one transaction each: write, read all rows, `shortOf(replay(rows))`, and roll back when something is short. The amount is `billsTotal(bills)`. Without a date, `movement_date` is `now()` of the database.
- 409 of a save: "No hay tantos billetes de 200 € según lo anotado. Cuenta la caja antes de retirar." With `'total'`: "No hay tanto dinero según lo anotado. Cuenta la caja antes de retirar." 409 of a delete: "No se puede eliminar: el resto de movimientos no cuadraría. Cuenta la caja y vuelve a intentarlo." A message never says how much there is.

- [ ] **Step 1: Write the failing tests of the check and of the addresses.**

```ts
const BILLS = { 500: 0, 200: 1, 100: 0, 50: 2 };
it.each([
  ['a withdrawal', { movementType: 'withdrawal', bills: BILLS }],
  ['a past day', { movementType: 'deposit', bills: BILLS, movementDate: '2026-12-01T11:00:00.000Z' }],
  ['a count of an empty box', { movementType: 'count', bills: NO_BILLS }],
])('takes %s, also after a trip through JSON', …);
it.each([
  ['a deposit of nothing', …], ['three of four values', …], ['half a bill', …], ['1000 bills', …], ['-1 bill', …],
  ['tomorrow', …], ['a count with a date', …], ['a note of 256 characters', …],
  ['the old form', { movementType: 'deposit', amount: 50, movementDate: '2026-12-01T00:00:00.000Z' }],
  ['the old kind', { movementType: 'adjustment', bills: BILLS }],
])('refuses %s', …);
```

In the API test: every case of the table above, 401 without a session at all three addresses, both messages of a refused save, and that `lib/safeboxActions` gets the user of the session.

- [ ] **Step 2: Write the failing database tests,** opt-in with `SAFEBOX_DB_TEST=1`, with the guards, the random user and the clean-up of `agent-db.test.ts`. No mocks.

```ts
it('makes a count match when the forgotten withdrawal is added', …); // BOX of Task 2 → 750 before and after, 'differs' → 'match'
it('refuses more bills than there are, and saves nothing', …); // { ok: false, short: 200 }; readSafebox as before
it('takes a withdrawal from before the last count, whatever it leaves', …);
it('keeps a movement on its side of a count, one millisecond away', …); // movementDate of the count, as readSafebox gives it, −1 ms and +1 ms
it('deletes a wrong count', …); // the count before it is in force again
it('refuses a delete that leaves too little, and takes it after a new count', …);
it('goes on from rows of the version before', …); // plain INSERTs without bills, with cents and at UTC midnight
it.each(['a count without bills', 'three of four values', 'a wrong sum', 'a deposit of nothing'])('the table refuses %s', …); // plain INSERTs
it('never touches the rows of another user', …); // read, delete
```

- [ ] **Step 3: Run** `pnpm exec jest safebox` and the database test. Expected: FAIL.
- [ ] **Step 4: Implement, and run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(safebox): keep every count and move cash by bill`, with this footer, the only one of the branch:

```
BREAKING CHANGE: the cash is now worked out from the last count, amounts are
picked as bills, /api/safebox answers in another shape, and the page moves from
/safebox to /cash. The version before cannot read the new counts.
```

---

### Task 4: The name and the address

**Files:**

- Modify: `config/nav.ts`, `config/shortcuts.ts`, `next.config.mjs`, `AGENTS.md` (its row in "Where things are"), `docs/superpowers/specs/2026-12-24-keyboard-shortcuts-design.md` (only the row of `G` in its table of keys, because `AGENTS.md` sends people there)
- Move: `app/safebox/` to `app/cash/`
- Test: `__tests__/config/shortcuts.test.ts`

Decisions: name "Caja débil", address `/cash`, icon `Package`, key `f`. Page title "Caja débil | FinanzApp". The redirect from `/safebox` is not permanent, like the one of `/`. All other old documents in `docs/superpowers/` stay as they are. The picture in the README shows the menu, and Task 9 makes it again.

- [ ] **Step 1: Write the failing test.**

```ts
it('opens the cash page with F', () => {
  expect(GO_KEYS).toContainEqual({
    key: 'f',
    name: 'Caja débil',
    href: '/cash',
  });
});
```

- [ ] **Step 2: Run** `pnpm exec jest config`. Expected: FAIL. **Implement, and run** it with `shortcuts` and `sidebar`. Expected: PASS. Delete `.next` after the move: an old build in it still names `app/safebox`, and `tsc` reads that.
- [ ] **Step 3:** With `pnpm dev`, `curl -sI http://localhost:3000/safebox` answers 307 with `location: /cash`.
- [ ] **Step 4: Commit** `feat(shell): call the cash page Caja débil, at /cash`

---

### Task 5: Hide, show, and the key M

**Files:**

- Create: `components/safebox/use-reveal.ts`
- Modify: `components/shortcuts/targets.ts` (`'reveal'`), `components/shortcuts/keyboard-shortcuts.tsx`, `components/shortcuts/shortcuts-window.tsx`, and the table of keys of Task 4: `M`, "Shows or hides the amounts (Caja débil)"
- Test: `__tests__/components/safebox/use-reveal.test.tsx`, new cases in both shortcut tests

**Interfaces:**

- Produces:

```ts
const REVEAL_MS = 60_000;
/** Starts hidden, and hides again by itself. */
export function useReveal(): {
  shown: boolean;
  show: () => void;
  hide: () => void;
};
```

- The button that shows and hides carries `data-shortcut="reveal"`. `M` presses it.

Decisions:

- Use is `pointermove`, `pointerdown`, `keydown`, `wheel`, `touchmove` and `scroll`, caught on `window` in the capture phase. It listens only while the amounts are shown.
- Every second, and before an event counts as use, it compares `Date.now()` with the last use and hides after `REVEAL_MS`.
- `visibilitychange` to hidden and `pagehide` hide with `flushSync`. The browser may keep the page or take its picture right after them.
- `M` goes after the line that stops keys while a window is open. In the list of keys, under "General": "Mostrar u ocultar la caja", `M`.

- [ ] **Step 1: Write the failing tests,** with fake timers and a button that calls `show` and reads "a la vista" or "oculto".

```ts
it('starts hidden, and hides 60 s after the last use', …); // show; 59 s: shown; 2 s more: hidden
it.each(['pointermove', 'keydown', 'wheel', 'scroll'])('%s starts the 60 s again', …); // 50 s, event, 50 s: shown; 11 s: hidden
it('hides as soon as the tab is in the background', …); // document.hidden, visibilitychange: at once, without moving the timers
it('hides before the browser keeps the page', …); // pagehide
it('hides at the first move after the computer slept', () => {
  show();
  jest.setSystemTime(Date.now() + 2 * 3_600_000); // the timers did not run
  fireEvent.pointerMove(window);
  expect(screen.getByText('oculto')).toBeInTheDocument();
});

// keyboard-shortcuts.test.tsx
it('M presses the button that shows the amounts', …);
it('M is a letter in a field, and does nothing behind a window', …);
// shortcuts-window.test.tsx
expect(line('Mostrar u ocultar la caja')).toContain('M');
```

- [ ] **Step 2: Run** `pnpm exec jest use-reveal shortcuts`. Expected: FAIL. **Implement, and run again.** Expected: PASS.
- [ ] **Step 3: Commit** `feat(safebox): show the amounts with M and hide them after a minute`

---

### Task 6: The words, the order, and the field for bills

**Files:**

- Create: `components/safebox/movement-date.ts`, `components/safebox/words.ts`, `components/safebox/bills-input.tsx`
- Test: `__tests__/components/safebox/{movement-date.test.ts,words.test.ts,bills-input.test.tsx}`

**Interfaces:**

- Consumes: Task 2; `entryDateFields`, `entryInstant` of `components/entry-date.ts`; `Money`, `formatCurrency`
- Produces:

```ts
// movement-date.ts. Pure.
/** The calendar day of an instant, `YYYY-MM-DD`. An old row, at UTC midnight, keeps its day in every zone. */
export function dayOf(instant: string | Date, zone: string): string;
/** The counts of one day, oldest first. */
export function countsOn(
  day: string,
  rows: SafeboxRow[],
  zone: string,
): SafeboxRow[];
/**
 * A gap is a place among the counts of a day: 0 is before the first one,
 * `counts.length` after the last one. Null when the person has to say it.
 */
export function defaultGap(counts: SafeboxRow[]): number | null;
/** One label per gap. Empty on a day without a count. */
export function gapLabels(counts: SafeboxRow[], zone: string): string[];
/** The instant to send. Undefined is now, by the clock of the server. */
export function movementInstant(
  day: string,
  gap: number,
  counts: SafeboxRow[],
  now: Date,
  zone: string,
): string | undefined;
/** The first count after this instant. */
export function nextCount(
  instant: string | undefined,
  rows: SafeboxRow[],
): SafeboxRow | null;

// words.ts. Pure.
const COUNT_DUE_DAYS = 30;
/** "3 dic", and "3 dic 2025" in another year than `now`. */
export function dayText(instant: string, now: Date, zone: string): string;
export function billsText(bills: Bills): string;
export function differenceText(difference: SafeboxDifference): string;
export function statusText(rows: SafeboxRow[], now: Date, zone: string): string;
/** What happened since the last count, for a count that does not match. */
export function sinceText(rows: SafeboxRow[], now: Date, zone: string): string;

// bills-input.tsx
export function BillsInput(props: {
  value: Bills;
  onChange: (bills: Bills) => void;
  /** The field for 500 €, for the cursor after a mistake. */
  firstRef?: React.Ref<HTMLInputElement>;
}): React.JSX.Element;
```

- [ ] **Step 1: Write the failing tests of the order.** The zone is `Europe/Madrid`, now is `2026-12-26T18:00+01:00`. ONE is a matching count today at 10:00. TWO are counts today at 9:00 and 18:00 that did not match.

| Case                                       | Result                                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `gapLabels` of ONE                         | "Antes del recuento (10:00)", "Después del recuento (10:00)"                                      |
| `gapLabels` of TWO                         | "Antes del recuento (9:00)", "Entre los recuentos (9:00 y 18:00)", "Después del recuento (18:00)" |
| `defaultGap` of ONE, of a start, of TWO    | 1, 1, `null`                                                                                      |
| Today, no count, or after the last one     | `undefined`                                                                                       |
| Today, before ONE                          | `2026-12-26T08:59:59.999Z`                                                                        |
| Today, between TWO                         | one millisecond before the count of 18:00                                                         |
| 20 December, and 20 July, no count         | `2026-12-20T11:00:00.000Z`, `2026-07-20T10:00:00.000Z`                                            |
| A past day with a count, after it          | one millisecond after that count                                                                  |
| `nextCount` of 20 December, of `undefined` | the count of ONE, `null`                                                                          |
| A count at `2026-12-25T23:30:00Z`          | is one of `countsOn('2026-12-26', …)`                                                             |
| `dayOf('2026-12-18T00:00:00.000Z', …)`     | `2026-12-18`, also in `America/New_York`                                                          |

- [ ] **Step 2: Write the failing tests of the words.**

| Input                                            | Text                                                                                         |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `billsText` of 1, 0, 2 and 10 bills              | 1 × 500 €, 2 × 100 €, 10 × 50 €                                                              |
| One 50 missing; two missing                      | Falta 1 billete de 50 €; Faltan 2 billetes de 50 €                                           |
| One 200 left over; three left over               | Sobra 1 billete de 200 €; Sobran 3 billetes de 200 €                                         |
| 1 × 500, 2 × 200 and 3 × 50 missing              | Faltan 1 billete de 500 €, 2 de 200 € y 3 de 50 €                                            |
| One 100 missing, two 50 left over                | Falta 1 billete de 100 € y sobran 2 de 50 €                                                  |
| −50 € and +1250 €, bills not known               | Faltan 50,00 €; Sobran 1.250,00 € (as `formatCurrency` writes them)                          |
| Status: no count                                 | Sin contar todavía.                                                                          |
| Status: a start today                            | Contada hoy.                                                                                 |
| Status: a match yesterday at 23:50; 29 days ago  | Contada ayer. Cuadraba.; Contada hace 29 días. Cuadraba.                                     |
| Status: 30 days ago, did not match               | Contada hace 30 días. No cuadraba. Toca contar.                                              |
| Since: a match on 3 Dec, then one in and one out | El 3 dic cuadraba. Desde entonces hay 1 ingreso y 1 retirada. ¿Olvidaste anotar algo?        |
| Since: 3 Dec 2025 did not match, then two in     | El 3 dic 2025 tampoco cuadraba. Desde entonces hay 2 ingresos. ¿Olvidaste anotar algo?       |
| Since: a start on 3 Dec, then nothing            | El 3 dic fue el primer recuento. Desde entonces no hay nada anotado. ¿Olvidaste anotar algo? |
| Since: no count yet                              | Es el primer recuento con billetes. Si acabas de sacar los de menos de 50 €, puede ser eso.  |

- [ ] **Step 3: Write the failing tests of the field.** Each value is a text field, "Billetes de 500 €", between the buttons "Un billete de 500 € menos" and "Un billete de 500 € más". Zero is an empty field with the placeholder 0. The field for 500 € is `data-first-field`. All have `inputMode="numeric"` and `autoComplete="off"`: the browser must not offer old numbers. Below them, "Total" and the sum.

```tsx
it('types 12, and the total follows', …); // 'Billetes de 50 €' → { …NO_BILLS, 50: 12 }, 600,00 €
it('goes up and down by one with the arrows and the buttons, from 0 to 999', …);
it('goes from value to value with Tab', …); // the buttons have tabIndex -1
it.each(['1250', '1,5', '-1', 'dos'])('ignores %s', …); // onChange is not called: never a part of it
```

- [ ] **Step 4: Run** `pnpm exec jest components/safebox`. Expected: FAIL. **Implement, and run again,** also with `TZ=UTC` and `TZ=America/New_York`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(safebox): pick bills, and put a movement before or after a count`

---

### Task 7: The page

**Files:**

- Create: `components/safebox/safebox-view.tsx`, `components/safebox/concealed.tsx`
- Rewrite: `components/safebox/safebox-overview.tsx`, `components/safebox/safebox-history.tsx`
- Modify: `app/cash/page.tsx` (only the view and the metadata), `app/cash/loading.tsx` (four tiles), `lib/safebox-data.ts`
- Test: `__tests__/components/safebox/safebox-view.test.tsx`

**Interfaces:**

- Consumes: Tasks 2, 5 and 6; `openSafeboxForm`, `useSafeboxChanged` of `safebox-form-sheet.tsx`
- Produces:

```ts
// lib/safebox-data.ts
/** The cash now and every row. Null when it could not be loaded. */
export async function getSafebox(): Promise<SafeboxState | null>;

export function SafeboxView(): React.JSX.Element;
export function SafeboxOverview(props: {
  state: SafeboxState;
  shown: boolean;
  onCount: () => void;
}): React.JSX.Element;
export function SafeboxHistory(props: {
  rows: SafeboxRow[];
  shown: boolean;
  onDeleted: () => void;
}): React.JSX.Element;
/** Dots for a hidden value, and "Importe oculto" for a screen reader. */
export function Concealed(props: { dots: number }): React.JSX.Element;
```

| Where                          | Hidden                      | Shown                                                                         |
| ------------------------------ | --------------------------- | ----------------------------------------------------------------------------- |
| Total                          | 5 dots                      | 750,00 €                                                                      |
| Tile "50 €"                    | 2 dots                      | × 1                                                                           |
| Ingreso, Retirada, an old kind | name, day, 4 dots           | the amount instead of the dots, and the bills, the note and "Quedan 800,00 €" |
| Recuento                       | name, day, Cuadra/No cuadra | also what was counted, and what was missing or left over                      |
| Recuento that is a start       | name, day, 4 dots           | what was counted instead of the dots                                          |

Decisions:

- The button next to the title says "Mostrar" with `Eye`, or "Ocultar" with `EyeOff`. Without a row there is no such button.
- Contar hides the amounts and then opens the window. Ingresar and Retirar only open it.
- Until the first count with bills, a card takes the place of the tiles: "Cuenta los billetes una vez", "Saca antes los billetes de menos de 50 €. Después de este recuento, la app sabe cuántos hay de cada valor.", button "Contar ahora". Without a row it is the only thing under the title.
- The old kinds keep their names, "Saldo inicial" and "Ajuste de recuento". The question before a delete is "¿Eliminar este movimiento de la caja?", and a refusal shows the message of the server, both as today.
- When it cannot load: "No se pudo cargar la caja." and "Reintentar", in place of everything under the title.

- [ ] **Step 1: Write the failing tests.** `getSafebox` answers `replay(BOX)`, with BOX of Task 2 and the note "a la cartera" on the withdrawal.

```tsx
it('has no amount, no bill and no note in the page before Mostrar', async () => {
  // after loading: the kinds, the days, "Cuadra"/"No cuadra" and the status are there
  const html = document.body.innerHTML;
  for (const secret of ['×', '750', '700', '900', 'Quedan', 'Falta', 'cartera'])
    expect(html).not.toContain(secret);
});
it('shows all of it with Mostrar, and nothing after Ocultar', …);
it('hides when Contar opens, and not when Retirar opens', …);
it('says if a count matched, and a start says nothing', …); // no "No cuadra" on 3 Dec
it('asks for one count while the bills are not known', …); // OLD of Task 2: no tiles, "Sin contar todavía.", history and Ingresar are there
it('shows only that request when there is no row', …); // no Mostrar, no Ingresar
it('loads again after a save, a delete, and with Reintentar', …);
it('asks before a delete, and shows why it was refused', …);
```

- [ ] **Step 2: Run** `pnpm exec jest safebox-view`. Expected: FAIL. **Implement, and run again.** Expected: PASS.
- [ ] **Step 3: Commit** `feat(safebox): open the page with every amount hidden`

---

### Task 8: The two forms

**Files:**

- Rewrite: `components/safebox/safebox-movement-form.tsx`, `components/safebox/safebox-count-form.tsx`, `__tests__/components/safebox/safebox-form-sheet.test.tsx`
- Modify: `components/safebox/safebox-form-sheet.tsx`, `components/safebox/safebox-view.tsx`, `lib/safebox-data.ts` (drop `getSafeboxSummary` and `getSafeboxMovements`), `types/finance.ts` (drop the five old `Safebox…` types)

**Interfaces:**

- Consumes: Tasks 2, 6 and 7
- Produces:

```ts
export type SafeboxFormMode = 'deposit' | 'withdrawal' | 'count';
/** `onSaved` loads the page again. */
export function SafeboxFormSheet(props: {
  rows: SafeboxRow[];
  onSaved: () => void;
}): React.JSX.Element;
/** Of both forms. `onSaved` runs as soon as the row is stored, `onClose` only closes. */
type FormProps = { onSaved: () => void; onClose: () => void };
// lib/safebox-data.ts
export async function createSafeboxMovement(
  input: NewSafeboxMovement,
): Promise<void>;
```

The page has one loader now, so the event `finanzapp:safebox-changed` and `useSafeboxChanged` go, and the sheet needs no router. `openSafeboxForm` stays.

**Ingresar and Retirar.** Titles, explanations, "Fecha", "Nota (opcional)" and the save buttons stay as today; the bills take the place of "Cantidad".

- The question is a group of native radio buttons, in the style of "Coincidir etiquetas" in `components/search-filter.tsx`, each with `tabIndex={0}`: Safari skips one without it. "Ese día contaste la caja. ¿Fue antes o después?" Another day starts again with `defaultGap`.
- When `nextCount` finds a count: "Va antes del recuento del 26 dic, así que no cambia lo que hay ahora."
- Mistakes, at their field, with the cursor there: "Elige al menos un billete", "La fecha no puede ser futura", "El año no es válido", "Elige si fue antes o después del recuento".

**Contar.** Title as today. "Cuenta los billetes que hay en la caja. Después la app te dice si cuadra."

1. Comparar carries `data-shortcut="save"`. It is off while it works, and then says "Comparando…".
2. It calls `getSafebox()` and `differenceFrom`. No rows, or a match: it saves the count at once.
3. Saved: the fields go. "Cuadra. Recuento guardado.", or "Recuento guardado." without rows. The cursor is on "Cerrar".
4. No match: `differenceText`, `sinceText`, and small "Si lo recuerdas más tarde, anótalo con su fecha." The buttons are "Volver a contar" and "Guardar recuento", and the second one now carries `data-shortcut="save"`. It saves and closes. Changing a number leads back to step 1, as "Volver a contar" does.
5. When something fails, the numbers and the buttons stay as they were, and the window says "No se pudo comparar. Inténtalo de nuevo.", the message of the server, or "No se pudo guardar el recuento."

- [ ] **Step 1: Write the failing tests of Ingresar and Retirar.**

```tsx
it('starts in the bills of 500 €, and sends bills and no date for today', …); // { movementType: 'withdrawal', bills: { …NO_BILLS, 50: 1 }, note: null }
it('sends noon of another day', …);
it('asks before or after only on a day with a count', …);
it('has "after" selected after a match, and nothing after a difference', …); // and does not save without an answer
it('says that a movement before a count does not change the cash now', …);
it('says at the field what is missing or wrong, and sends nothing', …); // no bill, tomorrow, year 0930
it('keeps the bills and shows the reason when the server refuses', …);
it('saves once when it is pressed twice', …);
```

- [ ] **Step 2: Write the failing tests of Contar.**

```tsx
it('never shows what should be there', …); // neither before nor after Comparar: no "800"
it('compares with the data of now, not with the rows of the page', …);
it('saves a match at once, and the page has it before the window closes', …); // the reload runs before Cerrar; then Esc
it('names what is missing and since when, and saves only with Guardar recuento', …);
it('keeps the numbers with Volver a contar', …);
it('saves the very first count without comparing', …); // "Recuento guardado.", no "Cuadra"
it('shows how the first count with bills differs from the old total', …); // "Faltan 50,00 €"
it('does nothing at a second ⌘↵ while it compares', …); // getSafebox once, nothing saved twice
it.each(['comparing', 'saving'])('keeps the numbers when the connection drops while %s', …); // then once more: one row
```

- [ ] **Step 3: Run** `pnpm exec jest safebox`. Expected: FAIL. **Implement, and run again.** Expected: PASS.
- [ ] **Step 4:** `grep -rniE "fuerte|Vault" app components config lib` finds nothing. `pnpm knip` passes.
- [ ] **Step 5: Commit** `feat(safebox): count first, and compare afterwards`

---

### Task 9: In the browser, and the end

**Files:**

- Create: `e2e/cash.spec.ts`
- Replace: `docs/repository/overview.webp`
- Delete: this plan

- [ ] **Step 1: Write the browser test,** one test, only with keys, as `e2e/keyboard.spec.ts`. CI runs it in three browsers on one database, and again after a failure. So it first empties the box over the API: it saves a count of zero, deletes every other row, and deletes that count.

```ts
test('keeps the cash of a month without showing it', async ({ page }) => {
  // page.clock.install(); /safebox leads to /cash, heading "Caja débil"
  // "Contar ahora": 2 × 200, 1 × 100, 4 × 50 → "Recuento guardado."
  // no "700" in main; M → 700,00 €; M → gone
  // Retirar 1 × 50, today: "Después del recuento" is selected → M → 650,00 €
  // Contar opens: hidden. 2 × 200, 1 × 100, 2 × 50 → "Falta 1 billete de 50 €" → Guardar recuento
  // Retirar 1 × 50, today: nothing selected; "Entre los recuentos" → the note about the count → saved
  // the newest count says "Cuadra", M → 600,00 €
  // page.clock.fastForward(61_000) → hidden; M, G I, G F → hidden
});
```

- [ ] **Step 2: Run it** as CI does, against the production build (`docs/local-database.md#ci`), in Chromium, Firefox and Chromium again on one database. Then all browser tests. Expected: PASS.
- [ ] **Step 3: Commit** `test(safebox): count, forget and remember in the browser`
- [ ] **Step 4: Look at the page** at 390 and at 1280 pixels, hidden and shown, with each window open, with no row, with old rows only, and with long notes. Do it with the keys only.
- [ ] **Step 5: Make the picture of the README again,** as `docs/development.md` says. Commit `docs(docs): show the new menu in the picture of the README`
- [ ] **Step 6: Run every check:** `pnpm check`, `pnpm knip`, `pnpm test`, `pnpm build`, and the database tests. `git diff origin/main -- package.json pnpm-lock.yaml` is empty, and `AGENTS.md` differs in one row.
- [ ] **Step 7: Get one fresh review** of the whole branch, by a reviewer that has only the design and the diff. Fix what it finds.
- [ ] **Step 8: Delete this plan.** A finished plan looks like open work. Commit `docs(plan): drop the finished plan of the cash count`.
- [ ] **Step 9: Open a draft pull request** with the template. Calculations affected: yes. Data migration required: yes, before the merge.

**After that, only with the owner's yes for each:** first the migration in production, then the merge with "Rebase and merge". `AGENTS.md` names the other order, migrations after the merge. Here that does not work: the new version needs the new columns at once, and the version that is live accepts them. The preview of the pull request has a database of its own. The page works there only after the migration ran there too.
